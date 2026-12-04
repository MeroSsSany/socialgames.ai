import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useNavigate } from "react-router-dom"
import { useAudioStreamer } from "../../component/Audio";

const socket = io("http://localhost:3000", {
    withCredentials: true,
    auth: { token: "mafia.ai-socialgames.ai-jnac482wc8030dam280" }
});

export default function Game() {
    const [username, setUsername] = useState("");
    const [chat, setChat] = useState({ chat: [] });
    const [players, setPlayers] = useState([]);
    const [allowSending, setAllowSending] = useState(false);
    const [prompt, setPrompt] = useState("");
    const [countdown, setCountdown] = useState(-1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [callback, setCallback] = useState(null);
    const [stage, setStage] = useState(0);
    const [role, setRole] = useState('Townie');
    const [mafiaChat, setMafiaChat] = useState({ chat: [] });
    const [nightMsg, setNightMsg] = useState("");
    const [lynchInfo, setLynch] = useState({ votes: [], messages: [] });
    const [voted, setVoted] = useState("Abstain"); // Match your initial dropdown default element value
    const [serverPlayers, setServerPlayers] = useState([])
    const [validTargets, setValidTargets] = useState([])
    const [uuid, setId] = useState("")
    const [started, setStarted] = useState(true)
    const [isPlaying] = useAudioStreamer(socket)

    const promptRef = useRef("");
    const timeoutRef = useRef(null);
    const intervalRef = useRef(null);
    const dayCount = useRef(0)
    const bottomRef = useRef(null);

    const scrollToBottom = () => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [chat]); // Fires whenever messages change

    const navigate = useNavigate()

    useEffect(() => {
        let socket;
        let isMounted = true;

        const initializeGame = async () => {
            try {
                setLoading(true);

                const usernameRes = await fetch("http://localhost:3000/api/username", { credentials: "include" });
                const usernameData = await usernameRes.text();
                if (!isMounted) return;

                if (usernameRes.ok) setUsername(usernameData);
                else { setError(usernameData); setLoading(false); return; }

                const lobbyData = await fetch("http://localhost:3000/api/lobby", {
                    credentials: "include"
                })

                const lobbyJ = await lobbyData.json()
                
                if (lobbyData.ok) {
                    setId(lobbyJ.id)
                } else {
                    console.error(lobbyJ)
                }

                const chatRes = await fetch("http://localhost:3000/api/lobby/current", { credentials: "include" });
                if (!isMounted) return;
                const chatJ = await chatRes.json();

                if (chatRes.ok) setChat(chatJ);
                else { setError(chatJ.error || "Failed to load lobby info"); setLoading(false); return; }

                const playersRes = await fetch("http://localhost:3000/api/lobby/current/players", { credentials: "include" });
                if (!isMounted) return;
                const playersJ = await playersRes.json();

                if (playersRes.ok) {
                    setPlayers(playersJ);

                    const myPlayerProfile = playersJ.find(p => p.name === usernameData);
                    if (myPlayerProfile) {
                        setRole(myPlayerProfile.role);
                    }

                } else {
                    setError(playersJ.error || "Failed to load players");
                    setLoading(false);
                    return;
                }

                setLoading(false);

                const handleIncomingRequest = (timer, valid, ackCallback) => {
                    console.log("Action request received. Time allotted:", timer, valid);

                    if (timeoutRef.current) clearTimeout(timeoutRef.current);
                    if (intervalRef.current) clearInterval(intervalRef.current);

                    setCountdown(timer);
                    setAllowSending(true);
                    setCallback(() => ackCallback);
                    setValidTargets(valid)

                    intervalRef.current = setInterval(() => {
                        setCountdown(prev => {
                            if (prev <= 1) {
                                clearInterval(intervalRef.current);
                                return -1;
                            }
                            return prev - 1;
                        });
                    }, 1000);

                    timeoutRef.current = setTimeout(() => {
                        if (typeof ackCallback === "function") {
                            ackCallback(promptRef.current + "—");
                        }
                        clearInputState();
                    }, timer * 1000);
                };

                const clearInputState = () => {
                    setPrompt("");
                    promptRef.current = "";
                    setAllowSending(false);
                    setCallback(null);
                    setCountdown(-1);
                };

                socket.on("day-request-message", (t, ack) => handleIncomingRequest(t, null, ack));
                socket.on("mafia-request-message", (t, ack) => handleIncomingRequest(t, null, ack));
                socket.on("day-request-vote", (t, valid, ack) => handleIncomingRequest(t, valid, ack));
                socket.on("mafia-request-vote", (t, valid, ack) => handleIncomingRequest(t, valid, ack));
                socket.on("doctor-request-vote", (t, valid, ack) => handleIncomingRequest(t, valid, ack));
                socket.on("sheriff-request-vote", (t, valid, ack) => handleIncomingRequest(t, valid, ack));
                socket.on("vigilante-request-vote", (t, valid, ack) => handleIncomingRequest(t, valid, ack));

                socket.on("game-player-update", async () => {
                    const res = await fetch("http://localhost:3000/api/lobby/current/players", { credentials: "include" });
                    const resJ = await res.json();

                    if (res.ok) {
                        const updatedArray = Object.keys(resJ).map(key => ({
                            name: key,
                            ...resJ[key]
                        }));
                        setPlayers(updatedArray);
                    } else console.error(resJ.message);
                });

                socket.on("message", (sender, message) => {
                    setChat(prevChat => {
                        const currentHistory = prevChat && Array.isArray(prevChat.chat) ? prevChat.chat : [];
                        return {
                            chat: [...currentHistory, { sender, message }]
                        };
                    });
                });

                socket.on("mafia-message", (sender, message) => {
                    setMafiaChat(pre => {
                        const currentHistory = pre.chat? pre.chat : [];
                        return {
                            chat: [...currentHistory, {sender, message}]
                        } 
                    })
                })

                socket.on("game-update", name => {
                    if (name == "night-discussion") {
                        setStage(6)
                        if (dayCount.current != 0) setMafiaChat(pre => {
                            return {
                                chat: [...(pre.chat ? pre.chat : []), { sender: "mafia.ai", message: `The night ${dayCount.current} begins.` }]
                            }
                        })
                    }

                    if (name == "night") {
                        setStage(0)
                        setNightMsg(role == "Townie"? "" : "Your selection will not be notified to other players")
                        if (dayCount.current != 0) setMafiaChat(pre => {
                            return {
                                chat: [...(pre.chat? pre.chat : []), {sender: "mafia.ai", message: `The night ${dayCount.current} begins.`}]
                            }
                        })
                    } else if (name == "day") {
                        setStage(1)
                        dayCount.current += 1
                        setChat(pre => {
                            return {
                                chat: [...(pre.chat ? pre.chat : []), {sender: "mafia.ai", message: `The ${dayCount.current} day begins`}]
                            }
                        })
                    } else if (name == "vote") setStage(2)
                    else if (name == "mafia") setStage(3)

                    setLynch({votes: [], messages: []})
                    setPrompt("")
                })

                socket.on("update-vote", (sender, voted, message) => {
                    setLynch(prev => {
                        const votes = [...prev.votes];
                        const index = votes.findIndex(v => v.name === voted);

                        if (index !== -1) {
                            votes[index] = {
                                ...votes[index],
                                votes: votes[index].votes + 1
                            };
                        } else {
                            votes.push({
                                name: voted,
                                votes: 1
                            });
                        }

                        return {
                            ...prev,
                            votes,
                            messages: [...prev.messages, { sender, message }]
                        };
                    });
                })

                socket.on("mafia-update-vote", (sender, voted, message) => {
                    setLynch(prev => {
                        const votes = [...prev.votes];
                        const index = votes.findIndex(v => v.name === voted);

                        if (index !== -1) {
                            votes[index] = {
                                ...votes[index],
                                votes: votes[index].votes + 1
                            };
                        } else {
                            votes.push({
                                name: voted,
                                votes: 1
                            });
                        }

                        return {
                            ...prev,
                            votes,
                            messages: [...prev.messages, { sender, message }]
                        };
                    });
                })

                socket.on("game-end", players => {
                    setServerPlayers(players)
                    setStage(5)
                })

                socket.on("game-started", () => {
                    setStarted(true)
                })

            } catch (err) {
                if (isMounted) {
                    console.error(err);
                    setError("A connection error occurred.");
                    setLoading(false);
                }
            }
        };

        initializeGame();

        return () => {
            isMounted = false;
            if (socket) socket.disconnect();
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, []);

    const send = (e) => {
        e.preventDefault();
        console.log(callback)
        if (typeof callback === "function") {
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            if (intervalRef.current) clearInterval(intervalRef.current);

            callback(prompt);
            setPrompt("");
            promptRef.current = "";
            setCountdown(-1);
            setAllowSending(false);
            setCallback(null);
        } else console.error("THERE IS A PROBELEM IN THE PROMPT", callback)
    };

    const getWord = () => {
        switch (role) {
            case "Sheriff": return "Investigate";
            case "Vigilante": return "Shoot";
            case "Doctor": return "Protect";
            default: return "Take Note of";
        }
    };

    const selectPlayer = (name) => (e) => {
        e.preventDefault();
        if (typeof callback === "function") {
            callback(name)
            setAllowSending(false)
            setCallback(null)
            setStage(0)
        }
    };

    const postLynchVote = (e) => {
        e.preventDefault();
        if (typeof callback === "function") {
            callback(JSON.stringify([voted, prompt]));
            setPrompt("");
            setValidTargets(null)
            setAllowSending(false)
            promptRef.current = "";
        }
    };

    const play = (e) => {
        e.preventDefault()
        navigate(`/lobby/${uuid}`)
    }

    console.log(validTargets)

    return (
        <>
            {loading ? (
                <main className="center-d"><h2>Loading...</h2></main>
            ) : error ? (
                <main className="center-d"><h3>{error || "An error occurred"}</h3></main>
            ) : !started? (
                <main className="center-d"><h2>Waiting for players...</h2></main>
            ) : (
                <main className="game-main">
                    <section className="players lobby-section">
                        <h2>Players</h2>
                        <div className="plr-select">
                            {players.map((plr, index) => (
                                <div className="plr" key={index}>
                                    <p>{`${plr.name} (${plr.role})`}</p>
                                    <pre>{plr.alive ? "Alive" : plr.recent ? "Dead this night" : "Dead"}</pre>
                                </div>
                            ))}
                        </div>
                    </section>

                    {stage === 6 ? (
                        <section className="chat lobby-section">
                            <div className="chat-name"><h2>MAFIA NIGHT CHAT</h2></div>
                            <div className="chat">
                                {mafiaChat.chat ? mafiaChat.chat.map((logs, index) => (
                                    <div key={index} className={`${logs.sender === username ? "me" : "other"} msg`}>
                                        <h3>{`${logs.sender} ${logs.sender === username ? "(Me)" : ""}`}</h3>
                                        <p>{logs.message}</p>
                                    </div>
                                )) : ""}
                            </div>
                            <form className="prompt" onSubmit={send}>
                                <div>
                                    <input
                                        value={prompt}
                                        disabled={countdown === -1}
                                        placeholder={countdown === -1 ? "Wait until you get handed the microphone." : "What will you say?"}
                                        onChange={e => { setPrompt(e.target.value); promptRef.current = e.target.value; }}
                                    />
                                    {countdown === -1 ? (
                                        <button type="submit" className="main-btn" disabled>Waiting...</button>
                                    ) : (
                                        <button type="submit" className="main-btn">{countdown}</button>
                                    )}
                                </div>
                            </form>
                        </section>
                    ) : ""}

                    {stage === 0 ? (
                        <section className="lobby-section center-d flex-col center-ho">
                            {allowSending ? (
                                <div className="header-force">
                                    <h2>Who to {getWord()} this Night?</h2>
                                </div>
                            ) : ""}
                            <div>
                                {!allowSending ? (
                                    <div className="cen">
                                        <h2 className="no-mrg">The Night begins!</h2>
                                        <p className="no-mrg">Some are sleeping, some are plotting. But for now, you are sleeping greatly!</p>
                                    </div>
                                ) : (
                                    <div className="player-select">
                                        {validTargets? validTargets.map((p, i) => (
                                            <button className="plr-option" key={i} onClick={selectPlayer(p)}>{p}</button>
                                        )) : players.map((p, i) => (
                                            <button className="plr-option" key={i} onClick={selectPlayer(p)}>{p}</button>
                                        )) }
                                    </div>
                                )}
                            </div>
                            {nightMsg.trim() !== "" ? <div><p>{nightMsg}</p></div> : ""}
                        </section>
                    ) : ""}

                    {stage === 1 ? (
                        <section className="chat lobby-section">
                            <div className="chat-name"><h2>CHAT</h2></div>
                            <div className="chat">
                                {chat.chat ? chat.chat.map((logs, index) => (
                                    <div key={index} className={`${logs.sender === username ? "me" : "other"} msg`}>
                                        <h3>{`${logs.sender} ${logs.sender === username ? "(Me)" : ""}`}</h3>
                                        <p>{logs.message}</p>
                                    </div>
                                )) : ""}

                                <div ref={bottomRef} />
                            </div>
                            <form className="prompt" onSubmit={send}>
                                <div>
                                    <input
                                        value={prompt}
                                        disabled={countdown === -1}
                                        placeholder={countdown === -1 ? "Wait until you get handed the microphone." : "What will you say?"}
                                        onChange={e => { setPrompt(e.target.value); promptRef.current = e.target.value; }}
                                    />
                                    {countdown === -1 ? (
                                        <button type="submit" className="main-btn" disabled>Reading</button>
                                    ) : (
                                        <button type="submit" className="main-btn">{countdown}</button>
                                    )}
                                </div>
                            </form>
                        </section>
                    ) : ""}

                    {stage === 2 ? (
                        <section className="lobby-section">
                            <h2>Who to Lynch?</h2>
                            <div className="main-info-lynch">
                                <div>
                                    {lynchInfo.votes.map((p, i) => (
                                        <div className="plr" key={i}>
                                            <p>{p.name}</p>
                                            <pre>{p.votes}</pre>
                                        </div>
                                    ))}
                                </div>
                                <div>
                                    {lynchInfo.messages.map((p, i) => (
                                        <div className="msg" key={i}>
                                            <h3>{p.sender}</h3>
                                            <p>{p.message}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <form className="prompt lynch" onSubmit={postLynchVote}>
                                {validTargets? <select required value={voted} onChange={e => setVoted(e.target.value)}>
                                    {validTargets.map((p, i) => <option key={i} value={p}>{p}</option> )}
                                </select>: <p>Awaiting...</p>}
                                <input
                                    className="main-input"
                                    placeholder={allowSending? "Why?" : "Wait until you get handed the voting card..."}
                                    value={prompt}
                                    disabled={!allowSending}
                                    required
                                    onChange={e => { setPrompt(e.target.value); promptRef.current = e.target.value; }}
                                />
                                <button type="submit" className="main-btn" disabled={!allowSending}>{allowSending? "Put in box" : "Wait"}</button>
                            </form>
                        </section>
                    ) : ""}

                            {stage == 3 ? <section className="lobby-section">
                                <h2>Who to Kill?</h2>
                                <div className="main-info-lynch">
                                    <div>
                                        {lynchInfo.votes.map((p, i) => (
                                            <div className="plr" key={i}>
                                                <p>{p.name}</p>
                                                <pre>{p.votes}</pre>
                                            </div>
                                        ))}
                                    </div>
                                    <div>
                                        {lynchInfo.messages.map((p, i) => (
                                            <div className="msg" key={i}>
                                                <h3>{p.sender}</h3>
                                                <p>{p.message}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <form className="prompt lynch" onSubmit={postLynchVote}>
                                    {validTargets? <select required value={voted} onChange={e => setVoted(e.target.value)}>
                                        {validTargets.map((p, i) => { if (!p) return; return <option key={i} value={p}>{p}</option> })}
                                    </select>:<p>Awaiting...</p>}
                                    <input
                                        className="main-input"
                                        placeholder="Why killing them???"
                                        value={prompt}
                                        required
                                        onChange={e => { setPrompt(e.target.value); promptRef.current = e.target.value; }}
                                    />
                                    <button type="submit" className="main-btn">Suggest</button>
                                </form>
                            </section> : ''}

                            {stage == 5? 
                            <section className="lobby-section center-d center-ho flex-col">
                                <div className="cen">
                                    <h1>The game has ended!</h1>
                                    <h3>Shout out to</h3>
                                        <div className="player-select">
                                            {serverPlayers.map((p, i) => (
                                                <div className="plr-option" key={i}>{p.name} ({p.role})</div>
                                            ))}
                                        </div>
                                </div>
                                <div>
                                    <h4>Thanks for playing mafia.ai</h4>
                                </div>
                                <div className="gap">
                                    <button className="main-btn secondary">Chat History</button>
                                    <button className="main-btn secondary">Role Decisions</button>
                                    <button className="main-btn" onClick={play}>Play Again</button>
                                </div>
                            </section>:""}
                </main>
            )}
        </>
    );
}
import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import "./MainLobby.css"
import { io } from "socket.io-client"
import { useAudioStreamer } from "../../component/Audio"

export default function MainLobby() {
    const [socket, setSocket] = useState(null)
    const [loading, setLoading] = useState(false)
    const [chatLogs, setChatLogs] = useState([])
    const [players, setPlayers] = useState([])
    const [ username, setUsername ] = useState("")
    const [err, setError] = useState()
    const [isHost, setHost] = useState(false)
    const [creatingPlayer, setCreatingPlayer] = useState(false)
    const [plrName, setPlrName] = useState("")
    const [isAI, setAI] = useState(false)
    const [model, setModel] = useState("")
    const [availableModels, setAvailableModels] = useState({})
    const { isPlaying } = useAudioStreamer(socket);

    const { uuid } = useParams()
    const navigate = useNavigate()

    const addPlayer = async (e) => {
        e.preventDefault();
        setCreatingPlayer(true);
    }

    const createPlayer = async (e) => {
        e.preventDefault()

        const res = await fetch(`http://localhost:3000/api/create/player/`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify({
                name: plrName,
                ai: isAI,
                model: model
            })
        })

        setCreatingPlayer(false)

        if (!res.ok) {
            const js = await res.json()
            alert(js.message)
        } else {
            fetchLobbyData()
            setPlrName("")
        }
    }

    const fetchLobbyData = async () => {
        setLoading(true)
        try {
            const resUsername = await fetch("http://localhost:3000/api/username", {
                method: "GET",
                credentials: "include"
            })

            const usernameData = await resUsername.text()

            if (resUsername.ok) {
                setUsername(usernameData)
            }

            const socket = io("http://localhost:3000/", {
                withCredentials: true,
                auth: { token: "mafia.ai-socialgames.ai-jnac482wc8030dam280" }
            })

            setSocket(socket)

            const resModels = await fetch("http://localhost:3000/api/models")

            if (resModels.ok) {
                const jsonModels = await resModels.json()
                setAvailableModels(jsonModels)
            }

            const res = await fetch("http://localhost:3000/api/lobby", {
                method: "GET",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                }
            })

            const json = await res.json()
            if (json.success) {
                setChatLogs(json.chat)
                setPlayers(json.players)
                setHost(json.host == usernameData)
                console.log(json, resUsername.body, json.host == usernameData)
            } else {
                if (res.status === 401) navigate("/login")
                throw new Error(json.message)
            }

            socket.on("player-update", async () => {
                const res = await fetch("http://localhost:3000/api/lobby", {
                    method: "GET",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json"
                    }
                })

                const json = await res.json()
                if (json.success) {
                    setChatLogs(json.chat)
                    setPlayers(json.players)
                    setHost(json.host == usernameData)
                    console.log(json, resUsername.body, json.host == usernameData)
                } else {
                    if (res.status === 401) navigate("/login")
                    throw new Error(json.message)
                }
            })

            socket.on("game-start", () => navigate("/game"))

            return () => {
                socket.disconnect()
            }

        } catch (e) {
            if (e.message == "Failed to fetch") {
                setError(new Error("Failed to access your lobby. Check for your connection."))
            } else setError(e)
        } finally {
            setLoading(false)
        }
    }

    const start = (e) => {
        e.preventDefault()

        fetch("http://localhost:3000/api/start", {
            method: "POST",
            credentials: "include"
        }).then(async res => {
            if (!res.ok) {
                throw new Error((await res.json()).message)
            } else navigate("/game")
        }).catch(e => alert(e.message))
    }

    const kick = (name) => async (e) => {
        e.preventDefault()
        
        const res = await fetch("http://localhost:3000/api/kick", {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                name
            })
        })

        if (res.ok) {
            fetchLobbyData()
        }
    }

    useEffect(() => {
        fetchLobbyData()
    }, [uuid, navigate]) 

    return (
        <>
        {loading ? <main className="center-d">
            <h2>Loading...</h2>
        </main> :
            false ? (
                <main className="center-d">
                    <h3>{err.message || "An error occurred"}</h3>
                </main>
            ) : (
                <main className="main">
                    <section className="players lobby-section">
                        <h2>Players</h2>
                        <div className="plr-select">
                            {players.map((plr, i) => (<div className="plr fill" key={i}><p>{plr.name + " " + (plr.ai? "(AI)":"")}</p>{!plr.host && isHost? (<button onClick={kick(plr.name)}>Kick</button>) : ""}</div>))}
                        </div>
                        {isHost? <div className="plr-settings">
                            <button className="secondary" onClick={addPlayer}>Add Player</button>
                            <button className="main-btn" onClick={start}>Start</button>
                        </div> : ""}
                    </section>
                    <section className="chat lobby-section">
                        <div className="chat-name"><h2>Lobby Chat</h2></div>
                        <div className="chat">
                                    {chatLogs.map((logs, i) => {
                                        if (!logs) return null;
                                        return (
                                            <div key={i} className={`${logs.sender === username ? "me" : "other"} msg`}>
                                                <h3>{`${logs.sender ? logs.sender : "Anonymous"} ${logs.sender === username ? "(Me)" : ""}`}</h3>
                                                <p>{logs.message}</p>
                                            </div>
                                        );
                                    })}
                            <div className="msg other">
                                <h3>mafia.ai</h3>
                                <p>This chat is not available at the moment.</p>
                            </div>
                        </div>
                        <form className="prompt">
                            <div>
                                <input placeholder="Type your message (AI players will not respond to save credits)." />
                                <button type="submit">Send</button>
                            </div>
                        </form>
                    </section>

                    <section className="settings lobby-section">
                        <h2>Room Settings</h2>
                        <div>
                            <p>Coming soon!</p>
                        </div>
                    </section>

                    {/* POP UP */}
                    {creatingPlayer? <div className="modal"><div className="dia">
                        <h2>Create New Player</h2>
                        <input placeholder="Name" className="mini-input-prompt" onChange={(e) => {e.preventDefault(); setPlrName(e.target.value)}} value={plrName}/>
                        <div className="checkbox">
                            <input type="checkbox" onChange={(e) => {setAI(e.target.checked)}} checked={isAI}/>
                            <label>AI</label>
                        </div>
                        {isAI? <select className="mini-input-prompt" onChange={(e) => { e.preventDefault(); setModel(e.target.value)}} value={model}>
                            {Object.keys(availableModels).length > 0 ? Object.keys(availableModels).map((model, i) => <option value={model} key={i}>{availableModels[model]}</option>) : <option>{"No Models Available"}</option>}
                        </select> : ""}
                                <div className="spacing">
                                    <button className="main-btn" onClick={createPlayer}>Create</button>
                                    <button className="secondary" onClick={e => {e.preventDefault(); setCreatingPlayer(false)}}>Cancel</button>
                                    <button className="secondary" onClick={e => {
                                        e.preventDefault(); fetch("http://localhost:3000/api/tts", {
                                            method: "POST",
                                            credentials: "include"
                                        })}}></button>
                                </div>
                    </div></div> : ""}
                </main>
            )}
        </>
    );
}
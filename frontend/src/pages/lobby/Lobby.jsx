import { useState, useEffect } from "react";
import "./Lobby.css";
import { useNavigate } from "react-router-dom";
export default function Lobby() {
    const [lobbies, setLobbies] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [joining, setJoining] = useState(false);
    const [createError, setCreateError] = useState(null)

    const navigate = useNavigate()

    useEffect(() => {
        fetch("http://localhost:3000/api/games")
            .then((res) => {
                if (!res.ok) throw new Error("Failed to load lobby directory.");
                return res.json();
            })
            .then((data) => {
                setLobbies(data);
                setLoading(false);
            })
            .catch((err) => {
                setError(err.message);
                setLoading(false);
            });

    }, []); // Empty dependency array ensures this fires exactly once

    const createLobby = async (name) => {
        console.log("Attempting to create lobby:", name);
        setCreateError(null);

        try {
            const res = await fetch("http://localhost:3000/api/create", {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ name: name })
            });

            const data = await res.json(); // Cleanly unpacks the server's response
            
            if (res.status == 401) {
                navigate("/login")
            }

            if (res.ok && data.success) {
                navigate("/lobby/");
            } else {
                throw new Error(data.reason || "Failed to create lobby.");
            }

        } catch (e) {
            console.error("Lobby creation failed:", e);
            setCreateError(e.message);
        }

    };

    const joinLobby = async (id) => {
        const res = await fetch("http://localhost:3000/api/join", {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                lobby: id
            })
        })

        if (res.ok) {
            navigate("/lobby/"+id)
        } else {
            alert(await res.text())
            setJoining(false)
        }
    }

    return (
        <main className="lobby-c">
            <form onSubmit={e => {
                e.preventDefault()
                createLobby(e.target.lobby.value)}
            }>
                <h2>Create Lobby</h2>
                <input id="lobby" placeholder="Lobby Name" />
                <button type="submit">Create</button>
                {createError && <p style={{ color: "red" }}>Error: {createError}</p>}
            </form>

            <section>
                <h2>Available Lobbies</h2>

                {loading && <p>Scanning network rooms...</p>}
                {error && <p style={{ color: "red" }}>Error: {error}</p>}

                {/* 3. Handle Empty State */}
                {!loading && lobbies.length === 0 && (
                    <p>No active rooms found. Create one to begin!</p>
                )}

                {/* 4. Dynamically loop over the active backend array data */}
                {!loading && lobbies.map((lobby, index) => (
                    <div className="lobby" key={lobby.name || index}>
                        <div><p className="name">{lobby.name}</p><br /><p className="id">{lobby.id}</p></div>
                        <div>
                            <p className="host">Host</p>
                            <p className="hostname">{lobby.host || "System AI"}</p>
                        </div>
                        <div className="players">
                            <p className="count">Players: {lobby.players.length}</p>
                            <ul>
                                {lobby.players.map((p, i) => (
                                    <li key={i}>{p.name}</li>
                                ))}
                            </ul>
                        </div>
                        <p>{lobby.started? "In a round..." : "Ready. Join now!"}</p>
                        <button onClick={(e) => { 
                            e.preventDefault()
                            setJoining(true)
                            joinLobby(lobby.id)
                        } } disabled={joining}>Join</button>
                    </div>
                ))}
            </section>
        </main>
    );
}
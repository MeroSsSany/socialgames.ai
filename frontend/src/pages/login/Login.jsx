import { useEffect, useState } from "react";
import "./Login.css";
import { useNavigate } from "react-router-dom";

export default function Login() {
    const [username, setUsername] = useState("");
    const [error, setError] = useState("");
    const [disabled, setDisabled] = useState(false);
    const [voices, setVoices] = useState([])
    const [voice, setVoice] = useState("")

    const c = async () => {
        const res = await fetch("http://localhost:3000/api/tts");
        const js = await res.json()
        setVoices(js);
    }

    useEffect(() => { 
        c()
    }, [])

    const navigate = useNavigate();

    const post = async (e) => {
        e.preventDefault();
        setDisabled(true);
        setError("");

        fetch("http://localhost:3000/api/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify({
                username: username,
                voice: voice
            })
        })
            .then(async (res) => {
                if (res.status === 200) {
                    navigate("/lobbies");
                } else {
                    setDisabled(false);
                    const textError = await res.text();
                    setError(textError || "Login rejection encountered.");
                }
            })
            .catch(() => {
                setDisabled(false);
                setError("Couldn't login. Please check your WiFi connection.");
            });
    };

    return (
        <main className="login-c">
            <form onSubmit={post} className="login">
                <div>
                    <h2>Log in Form</h2>
                    <input
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Type a cool username..."
                        value={username}
                        id="username"
                        disabled={disabled}
                    />
                    <select className="mini-input-prompt marg-top" onChange={(e) => { e.preventDefault(); setVoice(e.target.value) }} value={voice}>
                        {voices.length > 0 ? voices.map((model, i) => <option className="blk" value={model} key={i}>{model}</option>) : <option>{"No Voices Available"}</option>}
                    </select>
                </div>
                <div>
                    {error ? <p className="error-text">{error}</p> : <br></br>}
                    <button type="submit" disabled={disabled}>{disabled ? "Logging in" : "Log in"}</button>
                </div>
            </form>
        </main>
    );
}
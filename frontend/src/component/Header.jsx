import "./Header.css"
import { Link } from "react-router-dom"

export default function Header() {
    return (
        <header>
            <h2>mafia.ai</h2>
            <div>
                <Link to="/" className="nav">Home</Link>
                <Link to="/about" className="nav">About</Link>
                <Link to="/lobbies" className="nav">Lobbies</Link>
            </div>
        </header>
    )
}
import { Outlet } from 'react-router-dom'
import './App.css'
import Header from './component/Header'

export default function App() {
    return (
        <div className="app-container">
            <Header />
            <Outlet />
        </div>
    )
}
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import Login from './pages/login/Login'
import Lobby from './pages/lobby/Lobby.jsx'
import MainLobby from './pages/game/MainLobby.jsx'
import Game from './pages/game/Game.jsx'

// 1. Create your routing map
const router = createBrowserRouter([
  {
    path: "/",
    element: <App />, // App serves as your core controller wrapper
    children: [
      {
        path: "/login", // When a user visits the root page
        element: <Login /> // Show the Login page layout
      },
      {
        path: "/lobbies",
        element: <Lobby />
      },
      {
        path: "/about",
        element: <div>About Page Coming Soon!</div> // Placeholder for about info
      },
      {
        path: "/lobby",
        element: <MainLobby />
      },
      {
        path: "/game",
        element: <Game />
      }
    ]
  }
])

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* 2. Provide the router to your whole application */}
    <RouterProvider router={router} />
  </StrictMode>,
)
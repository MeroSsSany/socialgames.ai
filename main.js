import express from "express";
import { Server } from "socket.io";
import { createServer } from "http"
import session from "express-session";
import { getSafeLobbies, getSafeLobby, isValidUsername, validateLobbyName } from "./safety.js";
import cors from "cors"
import { createLobby, lobbies, reset } from "./lobby.js";
import { createPlayer } from "./lobby.js";
import { getDefaultModel, getModels } from "./models.js";
import { assignRoles, checkWinCondition, processDay, processDoctor, processMafia, processSheriff, processVigilante, resolveNight } from "./game.js";
import { debug, delay, error, info, warn } from "./logger.js";
import { getDefaultVoice, getVoices, streamSpeechToClient } from "./tts.js";
import { configDotenv } from "dotenv";

configDotenv()

const app = express()
const server = createServer(app)
const usernames = []

const io = new Server(server, {
    cors: {
        origin: "http://localhost:5173",
        methods: [ "GET", "POST" ],
        credentials: true
    }
})

const sessionMiddleware = session({
    secret: "mafia.ai-socialgames.ai-jnac482wc8030dam280",
    cookie: {
        maxAge: 1000 * 60 * 60,
        secure: false
    },
    saveUninitialized: true,
    resave: true,
    rolling: true,
})

/**
 * 
 * @param {import("./lobby.js").Lobby} lobby 
 * @returns 
 */
function startLobby(lobby) {
    return async () => {
        lobby.started = true;

        const send = (plr, e, ...obj) => {
            info(`Sending ${e} to ${plr.name}`)
            io.to(`user:${plr.name}`).emit(e, ...obj)
        }

        const sendTTS = (plr, e, txt) => {
            
        }

        const msg = (type) => async (plr, timer) => {
            try {
                info("Await request for player " + plr.name + " for " + (timer * 1000) + "ms for "+type);
                const res = await io.to(`user:${plr.name}`).timeout(timer * 1000).emitWithAck(type + "-request-message", timer);
                debug(res)

                let normalizedMessage = {};

                if (type === "mafia") {
                    // If human sent a raw string, wrap it into the schema's required 'toTeamMembers' property
                    normalizedMessage = {
                        toTeamMembers: typeof res === 'string' ? res : (Array.isArray(res) ? res[0] : ""),
                        internalThinking: "Human teammate message"
                    };
                } else {
                    // Day discussion schema expects 'public'
                    normalizedMessage = {
                        public: typeof res === 'string' ? res : (Array.isArray(res) ? res[0] : ""),
                        internalThinking: "Human discussion action"
                    };
                }

                return JSON.stringify(normalizedMessage);
            } catch (e) {
                console.error(e);
                info(`${plr.name} did not respond in time.`);
                return null;
            }
        };

        const getValidTargets = (schema) => {
            const identifiers = Object.keys(schema.properties);

            for (let identifier of identifiers) {
                if (identifier == "reasoning") continue

                return schema.properties[identifier].enum
            }
        }

        const vote = (type) => async (plr, timer, schema) => {
            try {
                info("Await vote for player " + plr.name + " for " + (timer * 1000) + "ms for "+type);
                debug(getValidTargets(schema))
                const res = await io.to(`user:${plr.name}`).timeout(timer * 1000).emitWithAck(type + "-request-vote", timer, getValidTargets(schema));
                debug(res)

                let normalizedObject = {};

                switch (type) {
                    case "mafia":
                        normalizedObject = { toKill: typeof res === 'string' ? res : res[0], reasoning: Array.isArray(res) && res[1] ? res[1] : "No explicit reason provided." };
                        break;
                    case "doctor":
                        normalizedObject = { toProtect: typeof res === 'string' ? res : res[0], reasoning: "Human selection" };
                        break;
                    case "sheriff":
                        normalizedObject = { interrogate: typeof res === 'string' ? res : res[0], reasoning: "Human selection" };
                        break;
                    case "vigilante":
                        normalizedObject = { toShoot: typeof res === 'string' ? res : res[0], reasoning: "Human selection" };
                        break;
                    case "day":
                        try {
                            const parsed = JSON.parse(res)
                            debug(parsed)

                            const chosenTarget = Array.isArray(parsed) ? parsed[0] : parsed;
                            const humanReasoning = Array.isArray(parsed) && parsed[1] ? parsed[1] : "No explicit reason provided.";

                            normalizedObject = { toVote: chosenTarget, reasoning: humanReasoning };
                        } catch (e) {
                            error(e.message)
                            return null
                        }
                        
                        break;
                    default:
                        normalizedObject = { choice: res };
                }

                return JSON.stringify(normalizedObject);
            } catch (e) {
                console.error(e);
                info(`${plr.name} did not respond to vote in time.`);
                return null;
            }
        };

        const broadcast = (e, ...obj) => {
            for (let player of lobby.players) {
                if (player.ai) continue
                send(player, e, ...obj)
            }
        }

        const updateVote = (e, ...params) => broadcast(e, ...params)
        const update = (type) => (sender, msg) => broadcast(type, sender.name, msg)

        let win = false
        let ready = true

        const isReady = async () => {
            for (let plr of lobby.players.filter(p => !p.ai)) {
                const sockets = await io.to(`user:${plr.name}`).fetchSockets()

                if (sockets.length == 0) {
                    return false
                }
            }

            return true
        }

        assignRoles(lobby)

        for (let plr of lobby.players) {
            if (plr.ai) continue
            send(plr, "role-reveal", plr.name, plr.role)
        }

        // Await for players
        info("Awaiting for human players to connect...")
        await isReady()

        const timeout = performance.now() + 60000
        while (!ready && performance.now() < timeout) {
            ready = await isReady()
            await delay(500)
        }

        if (performance.now() >= timeout) {
            warn("Await timed out. Starting game...")
        } else info("All players connected. Starting game...")

        broadcast("game-started")

        while (!win) {
            await delay(2500)
            broadcast("game-update", "night")
            await processMafia(lobby, msg("mafia"), vote("mafia"), (plrs, voter, voted) => plrs.forEach(plr => send(plr, "mafia-update-vote", voter, voted)), update("mafia-message"), (plrs, e, ...obj) => plrs.forEach((plr) => send(plr, e, ...obj)))
            await processDoctor(lobby, vote("doctor"))
            await processSheriff(lobby, vote("sheriff"))
            await processVigilante(lobby, vote("vigilante"))
            resolveNight(lobby)
            broadcast("game-player-update")

            if (checkWinCondition(lobby)) break
            await delay(5000)

            broadcast("game-update", "day")
            await processDay(lobby, msg("day"), vote("day"), updateVote, update("message"))

            await delay(5000)
            broadcast("game-player-update")
            win = checkWinCondition(lobby)
        }

        broadcast("game-end", win, lobby.players)
        reset(lobby)
    }
}

// app.use(express.static(path.join(__dirname, "../frontend/dist")));
app.use(sessionMiddleware)
app.use(express.json())
app.use(cors({
    origin: "http://localhost:5173", // Grant access to your frontend
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
    allowedHeaders: ["Content-Type"]
}));

io.use((socket, next) => {
    sessionMiddleware(socket.request, {}, next)
})

app.get("/", (req, res) => {

})

// API
app.post("/api/login", async (req, res) => {
    if (req.session && req.session.name) {
        return res.status(400).send(`Already logged in as ${req.session.name}`);
    }

    const username = req.body?.username;
    const voice = req.body.voice && getVoices().includes(req.body.voice)? req.body.voice : getDefaultVoice()

    if (!username) {
        return res.status(400).send("Username parameter is missing from request body.");
    }

    if (usernames.includes(username)) {
        res.status(400).send("This username has been already taken.")
    }

    const validation = await isValidUsername(username);

    if (validation.success) {
        req.session.name = username;
        req.session.voice = voice;
        usernames.push(username)
        res.status(200).send("Logged in successfully.");

    } else {
        res.status(400).send(validation.reason);
    }
});

app.get("/api/models", (req,res) => {
    res.json(getModels())
})

app.get("/api/tts", (req, res) => {
    res.json(getVoices())
})

app.post("/api/tts", (req, res) => {
    if (process.env.ALLOW_FREE_TTS == "true") {
        if (req.session != null && req.session.name != null && req.session.name != "") {
            const text = req.body?.text? req.body.text : "Welcome to mafia.ai";
            const model = req.body?.model? req.body.model : getDefaultVoice()

            streamSpeechToClient(text, model, io.to(`user:${req.session.name}`))
            return res.status(200).send()
        }

        return res.status(401).send()
    }

    return res.status(503).send()
})

app.get("/api/lobby/current", (req, res) => {
    if (req.session && req.session.name) {
        if (req.session.lobby) {
            const lobby = lobbies[req.session.lobby];

            if (lobby.started) {
                // FALLBACK: If chatHistory doesn't exist yet for this day, return an empty array instead of undefined
                const history = lobby.chatHistory[lobby.currentDay] || [];
                return res.status(200).json(history);
            } else {
                return res.status(400).json({ error: "Lobby is not started." });
            }
        } else {
            return res.status(401).json({ error: "You're not in a lobby." });
        }
    } else {
        return res.status(401).json({ error: "You are not logged in." });
    }
});

app.post("/api/create/player", async (req, res) => {
    if (req.session != null && req.session.name) {
        if (!req.body.name || req.body.name == "") {
            res.status(400).json({message: "The name must be not empty."})
            return;
        }

        const name = req.body.name;
        const voice = getVoices().includes(req.body.voice)? req.body.voice : getDefaultVoice() 

        if (req.session.lobby != null) {
            const lobby = lobbies[req.session.lobby]

            if (lobby.started) {
                res.status(400).json({message: "The lobby had started"})
                return
            }

            if (lobby.host == req.session.name) {
                if (lobby.players.map(p => p.name).includes(name)) {
                    res.status(400).json({message:"A player with that name already in the room."})
                    return
                }

                const validation = await isValidUsername(name)

                if (validation.success) {
                    const models = getModels()
                    const model = Object.keys(models).includes(req.body.model)? req.body.model : getDefaultModel()

                    const ai = req.body.ai
                    const player = createPlayer(name, ai? model : null, voice)
                    lobby.players.push(player);

                    res.status(200).json({message: "Successfully created an AI player.", username: name})
                } else res.status(400).json({message: validation.reason})
            } else res.status(401).json({message: "You are not a host to add a player."})
        } else res.status(401).json({message: "You are not joined in a lobby."})
    } else res.status(401).json({message: "You are not logged in."})
})

app.post("/api/kick", (req,res) => {
    if (req.session && req.session.name) {
        if (req.body.name) {
            const plrName = req.body.name

            if (req.session.lobby) {
                const lobby = lobbies[req.session.lobby]

                if (lobby) {
                    const player = lobby.players.findIndex(p => p.name == plrName);

                    if (player != -1) {
                        lobby.players.pop(player)
                        res.status(200).send("Kicked player successfully")
                    } else res.status(404).send("Player is not found.")
                } else res.status(404).send("Lobby is not found.")
            } else res.status(401).send("You are not in a lobby.")
        } else res.status(400).send("Player name is not provided")
    } else res.send(401).send("You are not logged in")
})

app.get("/api/games", (req, res) => {
    res.status(200)
    res.send(JSON.stringify(getSafeLobbies(lobbies))) 
})

app.get("/api/username", (req, res) => {
    if (req.session && req.session.name) {
        res.status(200)
        res.send(req.session.name)
    } else {
        res.status(401)
        res.send("You aren't logged in.")
    }
})

app.post("/api/start", (req, res) => {
    if (req.session && req.session.name) {
        if (req.session.lobby) {
            const lobby = lobbies[req.session.lobby]

            if (lobby.host != req.session.name) {
                res.status(401).json({message: "You are not the host"})
                return
            }

            if (lobby.started) {
                res.status(400).json({message: "The lobby is already started"})
                return
            }

            let c = 0;
            Object.values(lobby.settings.roles).forEach(roles => c += roles)
            if (c > lobby.players.length) {
                res.status(400).json({message:"There is not enough players to start. Required "+c+", but there is "+lobby.players.length+" players"})
                return
            }

            lobby.started = true
            startLobby(lobby)()
            res.status(200).json({message: "Starting...", id: lobby.id})
        } else res.status(401).json({message:"Not in a lobby"})
    } else res.status(401).json({message:"Not logged in"})
})

app.post("/api/join", (req, res) => {
    if (req.session && req.session.name) {
        const lobby = req.body.lobby
        if (!req.session.lobby) {
            if (lobbies[lobby]) {
                if (lobbies[lobby]) {
                    if (lobbies[lobby].started) {
                        res.status(400).send("The lobby had already started")
                        return
                    }

                    lobbies[lobby].players.push(createPlayer(req.session.name, null))
                    req.session.lobby = lobby
                    res.status(200).send("Joined successfully.")
                } else {
                    res.status(400).send("The lobby had already started.")
                }

            } else {
                res.status(404).send("The lobby is not found.")
            }
        } else {
            res.status(400).send("You are already in a lobby.")
        }

    } else res.status(401).send("You are not authorized. Please log in to join.")
})

app.get("/api/lobby", (req, res) => {
    if (req.session != null && req.session.name) {
        if (req.session.lobby) {
            const resp = { success: true, ...getSafeLobby(lobbies[req.session.lobby]) }

            res.status(200).json(resp)
        } else res.status(400).json({ success: false, message: "You are not in a lobby."})
    } else res.status(401).json({ success: false, message: "You are not logged in."})
})

app.post("/api/create", (req, res) => {
    if (!req.session || !req.session.name) {
        return res.status(401).json({ success: false, reason: "You are not logged in." });
    }

    if (!req.body || !req.body.name) {
        return res.status(400).json({ success: false, reason: "Missing the field 'name' that represents lobby name." });
    }

    if (req.session.lobby) {
        return res.status(400).json({ success: false, reason: "You are already in a lobby."})
    }

    const name = req.body.name;
    const result = validateLobbyName(name);

    if (result.success) {
        const lobbyId = createLobby(name, req.session.name);
        req.session.lobby = lobbyId
        
        return res.status(200).json({ success: true, name: name, id: lobbyId });
    } else {
        return res.status(400).json(result);
    }
});

app.get("/api/lobby/current/players", (req, res) => {
    if (!req.session || !req.session.name) {
        return res.status(401).json({ error: "You aren't logged in." });
    }
    if (!req.session.lobby) {
        return res.status(401).json({ error: "You aren't in a lobby." });
    }

    const lobby = lobbies[req.session.lobby];
    if (!lobby) {
        return res.status(404).json({ error: "Lobby not found." });
    }

    // If lobby hasn't started, return a clean empty array or basic public profile structure
    if (!lobby.started) {
        const publicPlayersList = lobby.players.map(plr => ({
            name: plr.name,
            role: "???",
            alive: true,
            recent: false
        }));
        return res.status(200).json(publicPlayersList);
    }

    const player = lobby.players.find(plr => plr.name == req.session.name);
    if (!player) {
        return res.status(403).json({ error: "You are not a participant in this match." });
    }

    const thisRole = player.role;

    // Defensively compute current target history index bounds safely
    const currentDayIndex = lobby.currentDay - 1;
    const missingHistory = !lobby.deathHistory || !lobby.deathHistory[currentDayIndex];

    const remapped = lobby.players.map(plr => {
        // Compute recent death cleanly
        const isRecentlyDead = plr.isAlive
            ? false
            : (missingHistory ? false : lobby.deathHistory[currentDayIndex].includes(plr.name));

        // Rule 1: Dead players reveal their roles to everyone
        if (!plr.isAlive) {
            return { name: plr.name, role: plr.role, alive: false, recent: isRecentlyDead };
        }

        // Rule 2: You always see your own true identity role
        if (plr.name === player.name) {
            return { name: plr.name, role: plr.role, alive: plr.isAlive, recent: isRecentlyDead };
        }

        // Rule 3: Mafia co-conspirators can see fellow Mafia members
        if (thisRole === "Mafia" && plr.role === "Mafia") {
            return { name: plr.name, role: plr.role, alive: plr.isAlive, recent: isRecentlyDead };
        }

        // Rule 4: Sheriff sees roles only for people they investigated (matching names as strings)
        if (thisRole === "Sheriff" && Array.isArray(lobby.sheriffResults) && lobby.sheriffResults.includes(plr.name)) {
            return { name: plr.name, role: plr.role, alive: plr.isAlive, recent: isRecentlyDead };
        }

        // Rule 5: Default hidden state for unknown living players
        return {
            name: plr.name,
            role: "???",
            alive: plr.isAlive,
            recent: isRecentlyDead
        };
    });

    return res.status(200).json(remapped);
});

io.on("connect", async socket => {
    const session = socket.request.session;
    if (session == null || session.name == null || session.lobby == null) {
        socket.disconnect(true)
        return
    }

    const sockets = await io.to(`user:${session.name}`).fetchSockets();
    if (sockets.length > 0) {
        warn("Detected extra socket while logging in: "+socket.request.session.name)
        for (const s of sockets) {
            if (s.id !== socket.id) {
                s.disconnect(true);
            }
        }
    }

    socket.join(`user:${session.name}`);
    info(`Socket connected: ${socket.id} bound to username: ${session.name}`);
})

server.listen(3000, () => {
    console.log("Launched on http://localhost:3000")
})
import { createLynch } from "./lobby.js";
import { getMessage } from "./lobby.js";
import { ai_error, debug, delay, error, warn } from "./logger.js";
import { getDefaultModel, send } from "./models.js";
import { MafiaStart } from "./prompts.js";
import { DirectAccusation, Discussion, Doctor, Kill, Lynch, MafiaDiscussion, Sheriff, Vigilante } from "./schema.js";

/**
 * Assigns roles randomly to players.
 * @param {import("./lobby").Lobby} lobby 
 */
export function assignRoles(lobby) {
    const pool = [];

    for (const [name, count] of Object.entries(lobby.settings.roles)) {
        for (let i = 0; i < count; i++) pool.push(name);
    }

    while (pool.length < lobby.players.length) pool.push("Townie");

    // Fisher-Yates Shuffle Algorithm
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    for (let i = 0; i < pool.length; i++) lobby.players[i].role = pool[i];
}

/**
 * Filters living or assigned players by role.
 * @param {import("./lobby").Lobby} lobby 
 * @param {"Mafia" | "Sheriff" | "Doctor" | "Vigilante" | "Townie"} role 
 */
export function getMembersOfRole(lobby, role) {
    let result = [];
    for (const player of lobby.players) {
        if (player.role === role) result.push(player);
    }
    return result;
}

/**
 * Handles the secret night discussion and final collective assassination target loop.
 * @param {import("./lobby").Lobby} lobby 
 * @param {Function} playerMafiaCallback
 * @param {Function} playerMafiaVoteCallback
 */
export async function processMafia(lobby, playerMafiaCallback, playerMafiaVoteCallback, voteUpdateCallback, updateCallback, sendCallback) {
    const mafias = getMembersOfRole(lobby, "Mafia").filter(m => m.isAlive);

    if (mafias.length === 0) return;

    // Fixed: Supported dynamic key dictionary structures safely avoiding sparse array mutations
    if (!lobby.mafiaChatHistory[lobby.currentDay]) {
        lobby.mafiaChatHistory[lobby.currentDay] = { day: lobby.currentDay, phase: "Night", chat: [] };
    }

    sendCallback(mafias, "game-update", "night-discussion")

    // 1. Only run team discussion rounds if there are multiple mafias alive to talk to each other!
    if (mafias.length > 1) {
        for (let round = 0; round < lobby.settings.mafiaRounds; round++) {
            for (const mafia of mafias) {
                const message = getFullMessageContext(lobby, mafia);

                try {
                    const response = await getMessage(lobby, mafia, message + "\n\nWhat will you say to your team?", MafiaDiscussion, playerMafiaCallback);
                    if (response == null) continue // player choosed to remain silent
                    
                    try {
                        const parsed = JSON.parse(response);
                        sendToChat(mafia, parsed.toTeamMembers, lobby.mafiaChatHistory[lobby.currentDay], updateCallback);
                    } catch (e) {
                        sendToChat(mafia, response, lobby.mafiaChatHistory[lobby.currentDay], updateCallback);
                    }

                } catch (e) {
                    warn(e)
                    continue
                }
            }
        }
    }

    await delay(5000)

    // 2. Voting Loop 
    let votes = {};
    sendCallback(getMembersOfRole(lobby, "Mafia"), "game-update", "mafia")
    
    for (const mafia of mafias) {
        const message = getFullMessageContext(lobby, mafia);
        let response
        try {
            response = await getMessage(lobby, mafia, message + "\n\nWhat do you choose to kill?", Kill(getTownies(lobby).map(p => p.name)), playerMafiaVoteCallback);
        } catch (e) {
            error(e.message)
            response = {/*something invalid to trigger a JSON error*/}
        }
        
        let voted
        let reason

        try {
            const json = JSON.parse(response);
            if (!getTownies(lobby).map(p => p.name).includes(json.toKill)) throw new Error("Incorrect target got from player "+mafia.name)

            votes[json.toKill] = votes[json.toKill] ? votes[json.toKill] + 1 : 1;
            voted = json.toKill
            reason = json.reasoning
        } catch (e) {
            const fallbackTarget = getTownies(lobby)[0];
            if (fallbackTarget) {
                votes[fallbackTarget.name] = (votes[fallbackTarget.name] || 0) + 1;
                voted = fallbackTarget.name
                reason = "Randomly selected"
            }

            if (mafia.ai) ai_error(`Incorrect target selected by ${mafia.name}, fallback to ${fallbackTarget.name}`)
        }

        voteUpdateCallback(getMembersOfRole(lobby, "Mafia"), mafia.name, voted, reason)
    }

    sendCallback(getMembersOfRole(lobby, "Mafia"), "game-update", "night")

    // 3. Process Tally & Final Target Assignment Safely
    const voteKeys = Object.keys(votes);
    if (voteKeys.length === 0) {
        lobby.decision.mafia = null;
        return;
    }

    const highestVoteCount = Math.max(...Object.values(votes));
    const topTargets = voteKeys.filter(name => votes[name] === highestVoteCount);
    const chosenNameTarget = topTargets[Math.floor(Math.random() * topTargets.length)];

    const targetPlayer = lobby.players.find(p => p.name === chosenNameTarget);
    lobby.decision.mafia = targetPlayer ? targetPlayer.uuid : null;
}

/** @param {import("./lobby").Lobby} lobby */
export async function processDoctor(lobby, playerCallback) {
    const doctors = getMembersOfRole(lobby, "Doctor").filter(d => d.isAlive);
    if (doctors.length === 0) return;
    const doctor = doctors[0];

    const lastNightIndex = lobby.currentDay - 1;
    const lastSavedUuid = (lastNightIndex >= 0 && lobby.doctorResults?.[lastNightIndex])
        ? lobby.doctorResults[lastNightIndex].uuid
        : null;

    const context = getFullMessageContext(lobby, doctor);

    const eligibleTargets = getEveryone(lobby)
        .filter(p => p.uuid !== lastSavedUuid)
        .map(p => p.name);

    const response = await getMessage(lobby, doctor, context + "\n\nWho will you protect tonight?", Doctor(eligibleTargets), playerCallback);

    try {
        const json = JSON.parse(response);
        const targetPlayer = lobby.players.find(p => p.name === json.toProtect);
        lobby.decision.doctor = targetPlayer ? targetPlayer.uuid : null;
    } catch (e) {
        lobby.decision.doctor = getRandomPlayer(getEveryoneExcept(lobby, lastSavedUuid));
    }
}

/** @param {import("./lobby").Lobby} lobby */
export async function processVigilante(lobby, playerCallback) {
    const vigilantes = getMembersOfRole(lobby, "Vigilante").filter(v => v.isAlive);
    if (vigilantes.length === 0 || (lobby.vigilanteBullets || 0) <= 0) return;
    const vigilante = vigilantes[0];

    const context = getFullMessageContext(lobby, vigilante);
    const targetNames = getEveryoneExcept(lobby, vigilante.uuid).map(p => p.name);

    const response = await getMessage(lobby, vigilante, context + "\n\nWill you shoot someone tonight?", Vigilante(targetNames), playerCallback);

    try {
        const json = JSON.parse(response);
        if (json.toShoot === "Skip" || !json.toShoot) {
            lobby.decision.vigilante = "Skip";
        } else {
            const targetPlayer = lobby.players.find(p => p.name === json.toShoot);
            lobby.decision.vigilante = targetPlayer ? targetPlayer.uuid : "Skip";
        }
    } catch (e) {
        lobby.decision.vigilante = "Skip";
    }
}

/** @param {import("./lobby").Lobby} lobby */
export async function processSheriff(lobby, playerCallback) {
    const sheriffs = getMembersOfRole(lobby, "Sheriff").filter(s => s.isAlive);
    if (sheriffs.length === 0) return;
    for (const sheriff of sheriffs) {

    const context = getFullMessageContext(lobby, sheriff);
    const targetNames = getEveryoneExcept(lobby, sheriff.uuid).map(p => p.name);

    const response = await getMessage(lobby, sheriff, context + "\n\nWho will you investigate tonight?", Sheriff(targetNames), playerCallback);

    try {
        const json = JSON.parse(response);
        const targetPlayer = lobby.players.find(p => p.name === json.interrogate);
        lobby.decision.sheriff = targetPlayer ? targetPlayer.uuid : null;
    } catch (e) {
        const plr = getRandomPlayer(getEveryoneExcept(lobby, sheriff.uuid));
        lobby.decision.sheriff = plr?.uuid ?? null;
    }}
}

function getRandomPlayer(players) {
    if (!players || players.length === 0) return null; // Guard clause
    return players[Math.floor(Math.random() * players.length)];
}

/**
 * Resolves the night choices collectively, processes kills/saves, 
 * updates player life status, and advances the game state to dawn.
 * @param {import("./lobby").Lobby} lobby 
 */
export function resolveNight(lobby) {
    const deadTonight = new Set();
    const mafiaTarget = lobby.decision.mafia;
    const doctorTarget = lobby.decision.doctor;
    const vigilanteTarget = lobby.decision.vigilante;
    const sheriffTarget = lobby.decision.sheriff;

    // Process Sheriff Interrogation 
    if (sheriffTarget) {
        const targetPlayer = lobby.players.find(p => p.uuid === sheriffTarget);
        lobby.sheriffResults.push(targetPlayer || null);
    } else {
        lobby.sheriffResults.push(null);
    }

    // Process Mafia Attack vs Doctor Save
    if (mafiaTarget) {
        if (mafiaTarget !== doctorTarget) {
            deadTonight.add(mafiaTarget);
        }
    }

    // Process Vigilante Shot vs Doctor Save
    if (vigilanteTarget && vigilanteTarget !== "Skip") {
        lobby.vigilanteBullets--;

        if (vigilanteTarget !== doctorTarget) {
            deadTonight.add(vigilanteTarget);
        }

        const shotPlayer = lobby.players.find(p => p.uuid === vigilanteTarget);
        lobby.vigilanteResult = shotPlayer || null;
    } else {
        lobby.vigilanteResult = null;
    }

    // Always log Doctor results to match index expectations
    if (doctorTarget) {
        const savedPlayer = lobby.players.find(p => p.uuid === doctorTarget);
        lobby.doctorResults.push(savedPlayer || null);
    } else {
        lobby.doctorResults.push(null);
    }

    // Transform UUIDs to explicit Names for death history logs
    const deathNamesThisNight = [];
    for (const playerUuid of deadTonight) {
        const victim = lobby.players.find(p => p.uuid === playerUuid);
        if (victim) {
            victim.isAlive = false;
            deathNamesThisNight.push(victim.name);
            debug(`${victim.name} has been killed.`)
        }
    }

    lobby.deathHistory.push(deathNamesThisNight);
    lobby.currentDay++;
    lobby.isNight = false;

    lobby.decision = {
        mafia: null,
        vigilante: null,
        sheriff: null,
        doctor: null
    };
}

function hasRepeatedEdgePattern(history, size) {
    if (history.length < size * 2) return false;

    const start = history.length - size * 2;

    for (let i = 0; i < size; i++) {
        const a = history[start + i];
        const b = history[start + size + i];

        if (a.from !== b.from || a.to !== b.to) {
            return false;
        }
    }

    return true;
}

/**
 * Processes the entire Daytime phase: multi-round debate followed by a public lynching vote.
 * @param {import("./lobby").Lobby} lobby 
 * @param {Function} playerCallback 
 * @param {Function} playerLynchCallback
 * @param {Function} sendCallback
 * @param {Function} updateCallback
 */
export async function processDay(lobby, playerCallback, playerLynchCallback, sendCallback, updateCallback) {
    const members = getEveryone(lobby)
    const validNames = members.map(p => p.name);

    if (members.length === 0) return;

    lobby.chatHistory[lobby.currentDay] = { day: lobby.currentDay, phase: "Day", chat: [] };
    lobby.votingHistory[lobby.currentDay] = []

    const history = [];
    const maximumRounds = (lobby.settings.rounds || 3) * members.length;

    let directedTo = null;
    let currentPlayer = members[Math.floor(Math.random() * members.length)];
    let round = maximumRounds;
    const currentChat = lobby.chatHistory[lobby.currentDay]

    while (round > 0) {
        const context = getFullMessageContext(lobby, currentPlayer);

        try {
            const response = await getMessage(lobby, currentPlayer, context, Discussion(validNames), playerCallback);
            const json = JSON.parse(response);
            let res = json.public ? json.public : "<stays silent>";

            sendToChat(currentPlayer, res, currentChat, updateCallback);

            let accused;
            if (currentPlayer.ai) {
                accused = json.directedTo;
            } else {
                accused = await send(`===== Chat History =====\n${toText(lobby.chatHistory)}\n\nAnalyse this last message: ${res}\nSent by ${currentPlayer.name}\nAnswer using schema.`, {
                    responseMimeType: "application/json",
                    responseSchema: DirectAccusation(validNames)
                }, getDefaultModel(), lobby);
            }

            if (!validNames.includes(accused)) {
                accused = validNames.filter(p => p != currentPlayer.name)[Math.floor(Math.random() * validNames.length)];
            }

            directedTo = accused;

        } catch (e) {
            sendToChat(currentPlayer, "<stays silent>", currentChat, updateCallback);
            error(`Error during ${currentPlayer.name}'s turn: ${e.message}\n${e.stack}`);
            directedTo = validNames.filter(p => p != currentPlayer.name)[Math.floor(Math.random() * validNames.length)];
        }

        history.push({
            from: currentPlayer.name,
            to: directedTo
        });

        let nextPlayerName;

        if (hasRepeatedEdgePattern(history, 2) || !directedTo) {
            const alternatives = members.filter((p) => p.name !== directedTo && p.name !== currentPlayer.name);
            const fallbackPool = alternatives.length > 0 ? alternatives : members;
            nextPlayerName = fallbackPool[Math.floor(Math.random() * fallbackPool.length)].name;
        } else {
            nextPlayerName = directedTo;
        }

        const nextPlayer = lobby.players.find(p => p.name === nextPlayerName);

        currentPlayer = (nextPlayer && nextPlayer.isAlive) ? nextPlayer : members[Math.floor(Math.random() * members.length)];
        round--;
    }

    await delay(5000);

    // 2. Voting Phase
    sendCallback("game-update", "vote");

    // Only collect votes from living players
    const livingMembers = members
    const livingNames = validNames

    for (const member of livingMembers) {
        const context = getFullMessageContext(lobby, member);

        try {
            const response = await getMessage(lobby, member, context, Lynch(livingNames), playerLynchCallback);
            const json = JSON.parse(response);

            const targetPlayer = lobby.players.find(p => p.name === json.toVote && p.isAlive) || { name: "Abstain" };
            lobby.votingHistory[lobby.currentDay].push(createLynch(member, json.reasoning, targetPlayer));
            sendCallback("update-vote", member.name, targetPlayer.name, json.reasoning);
        } catch (e) {
            lobby.votingHistory[lobby.currentDay].push(createLynch(member, "I am not sure", { name: "Abstain" }));
            sendCallback("update-vote", member.name, "Abstain", "I am not sure");
        }
    }

    // 3. Tally & Resolution Logic
    const voteTally = {};
    const activeLynches = lobby.votingHistory[lobby.currentDay];

    for (const vote of activeLynches) {
        const targetName = vote.lynching?.name;
        if (!targetName) continue;
        voteTally[targetName] = (voteTally[targetName] || 0) + 1;
    }

    const tallies = Object.keys(voteTally);
    if (tallies.length === 0) {
        sendCallback("vote", "Abstain");
        return;
    }

    const highestDayVoteCount = Math.max(...Object.values(voteTally));
    const topDayTargets = tallies.filter(name => voteTally[name] === highestDayVoteCount);

    // If there is a tie, nobody is lynched!
    if (topDayTargets.length > 1) {
        sendCallback("vote", "Abstain");
        return;
    }

    const finalLynchName = topDayTargets[0];
    if (finalLynchName == "Abstain" || finalLynchName == "Skip") return;

    const victim = lobby.players.find(p => p.name === finalLynchName);

    if (victim && victim.isAlive) {
        victim.isAlive = false;
        sendCallback("vote", victim.name);
        sendToChat({name:"System Message"}, `${victim.name} was lynched that day. There were ${victim.role}`, currentChat, updateCallback)
    }
}

/**
 * Evaluates the living roster to check if a team has achieved victory.
 * @param {import("./lobby").Lobby} lobby 
 * @returns {"Mafia" | "Town" | null} Returns the winning faction, or null if the game continues.
 */
export function checkWinCondition(lobby) {
    const alivePlayers = lobby.players.filter(p => p.isAlive);

    const mafiaCount = alivePlayers.filter(p => p.role === "Mafia").length;
    const townCount = alivePlayers.filter(p => p.role !== "Mafia").length;

    if (mafiaCount === 0) return "Town";
    if (mafiaCount >= townCount) return "Mafia";

    return null;
}

/** @param {import("./lobby").Lobby} lobby */
export function getEveryone(lobby) {
    return lobby.players.filter(p => p.isAlive);
}

/**
 * Filters the player list down to alive players excluding a target ID.
 * @param {import("./lobby").Lobby} lobby 
 * @param {string} uuid 
 */
export function getEveryoneExcept(lobby, uuid) {
    let result = [];
    for (const player of lobby.players) {
        if (player.uuid === uuid || !player.isAlive) continue;
        result.push(player);
    }
    return result;
}

/**
 * Gets all living non-mafia targets.
 * @param {import("./lobby").Lobby} lobby 
 */
export function getTownies(lobby) {
    let townies = [];
    for (const player of lobby.players) {
        if (player.isAlive && player.role !== "Mafia") townies.push(player);
    }
    return townies;
}

/**
 * Pushes a tracking log entry onto the target chat timeline.
 * @param {import("./lobby").Player} player 
 * @param {string} message 
 * @param {import("./lobby").Chat} chat 
 */
export async function sendToChat(player, message, chat, plrSend) {
    plrSend(player, message)
    if (chat && chat.chat) {
        chat.chat.push({
            sender: player.name,
            message: message
        });
    }
}

/**
 * Combines full history and dynamic role states to generate an airtight system prompt.
 * @param {import("./lobby").Lobby} lobby 
 * @param {import("./lobby").Player} player 
 */
function getFullMessageContext(lobby, player) {
    let main = MafiaStart;

    main += `\nYour name is ${player.name}.\n`;
    main += `\nHere is the current role settings:\n${displayRoles(lobby.settings.roles)}\nThe rest are Townies\n`;
    main += `\nIn this round, you are a ${player.role}.\nThere are these players:\n${getPlayersText(lobby)}\n`;

    main += `\n## Official Death History\n${displayDeath(lobby)}`
    main += `\n## Chat History\n${toText(lobby.chatHistory)}\n`;
    main += `\n## Official Lynching History\n${displayLynchHistory(lobby.votingHistory)}\n`;

    if (player.role === "Mafia") {
        main += `\n## [MAFIA] Chat History\n${toText(lobby.mafiaChatHistory)}\n`;
    } else if (player.role === "Doctor") {
        main += `\n## [DOCTOR] Protection History\n${toTextRole(lobby.doctorResults || [], "Doctor")}\n`;
    } else if (player.role === "Sheriff") {
        main += `\n## [SHERIFF] Interrogation History\n${toTextRole(lobby.sheriffResults || [], "Sheriff")}\n`;
    } else if (player.role === "Vigilante") {
        main += `\n## [Vigilante] Information\n- Bullets Remaining: ${lobby.vigilanteBullets || 0}\n`;
        if (lobby.vigilanteResult) {
            main += `- Shot ${lobby.vigilanteResult.name} who turned out to be a ${lobby.vigilanteResult.role}.\n`;
        }
    }

    return main;
}

/**
 * 
 * @param {import("./lobby.js").Lobby} lobby 
 */
function displayDeath(lobby) {
    const days = Object.keys(lobby.deathHistory);
    let text = "";

    for (const day of days) {
        text += `[Day ${day}]: `;

        const players = lobby.deathHistory[day];
        if (players.length === 0) {
            text += "No one died that day."
            continue
        }

        players.forEach((name, index) => {
            const player = lobby.players.find(p => p.name === name);

            text += `${name} (who is ${player?.role ?? "Unknown"})`;

            if (index < players.length - 2) {
                text += ", ";
            } else if (index === players.length - 2) {
                text += " and ";
            } else {
                text += ".";
            }
        });

        text += "\n";
    }

    return text;
}

/**
 * @param {any[]} list 
 * @param {"Sheriff" | "Doctor" } role 
 */
function toTextRole(list, role) {
    let result = "";
    if (role === "Doctor") {
        for (let i = 0; i < list.length; i++) {
            result += `${i + 1}. **Night ${i + 1}:** Protected ${list[i]?.name || "Nobody"}.\n`;
        }
    } else if (role === "Sheriff") {
        for (let i = 0; i < list.length; i++) {
            const entry = list[i];
            if (entry) {
                result += `${i + 1}. **Night ${i + 1}:** Investigated ${entry.name}, and flipped ${entry.role === "Mafia" ? "MAFIA" : "NOT Mafia"}\n`;
            }
        }
    }
    return result;
}

/**
 * Converts dynamic key logs into organized string text.
 * Fixed: Handled keys safely to match dictionary models.
 * @param {import("./lobby.js").Chat[]} chats 
 */
function toText(chats) {
    let history = "";
    if (!chats) return history;

    for (const dayKey of Object.keys(chats)) {
        const entry = chats[dayKey];
        if (!entry || !entry.chat) continue;
        history += `============== Day ${dayKey} ================\n`;
        for (const msg of entry.chat) {
            if (msg) history += `[${msg.sender}]: ${msg.message}\n`;
        }
    }
    return history;
}

/**
 * @param {import("./lobby").RolesSettings} roles 
 */
function displayRoles(roles) {
    let result = [];
    for (const [role, count] of Object.entries(roles)) {
        if (count > 0) result.push(`${count} ${role}${count > 1 ? "s" : ""}`);
    }
    return result.join(", ");
}

/**
 * Processes sequential dynamic dictionary objects down to prompt strings.
 * Fixed: Resolved deep dictionary traversal loops safely.
 */
function displayLynchHistory(history) {
    let result = "";
    if (!history) return result;

    for (const dayKey of Object.keys(history)) {
        const dayEntry = history[dayKey];
        if (!dayEntry) continue;

        for (const lynch of dayEntry) {
            if (lynch && lynch.sender && lynch.lynching) {
                result += `- [Day ${dayKey}] ${lynch.sender.name} voted to lynch ${lynch.lynching.name}, explaining: "${lynch.message}"\n`;
            }
        }
    }
    return result;
}

/**
 * @param {import("./lobby").Lobby} lobby 
 */
function getPlayersText(lobby) {
    let result = "";
    for (const player of lobby.players) {
        result += `- ${player.name} (${player.isAlive ? "Alive" : "DEAD - Role: " + player.role})\n`;
    }
    return result;
}
import { v4 as uuidv4 } from "uuid";
import { getConfigFromSchema, send } from "./models.js";
import { debug } from "./logger.js";
import { getDefaultVoice } from "./tts.js";

/**
 * @typedef {Object} Player
 * @property {string} uuid - The unique identifier for the player.
 * @property {string} name - The player's visible name.
 * @property {"Mafia" | "Doctor" | "Sheriff" | "Vigilante" | "Townie" | "None"} role - The secret identity alignment.
 * @property {boolean} ai - True if the player is an AI bot.
 * @property {string | null} model - The model ID string if the player is an AI bot. 
 * @property {boolean} isAlive - The life status of the player.
 * @property {string} voice - The voice of the player
 */

/**
 * @typedef {Object} Message
 * @property {string} sender - The visible name of the person sending the message.
 * @property {string} message - The actual text content.
 */

/**
 * @typedef {Object} Chat
 * @property {number} day - The round number this chat occurred in.
 * @property {"Day" | "Night"} phase - The phase of the round.
 * @property {Message[]} chat - The collection of messages sent during this phase.
 */

/**
 * @typedef {Object} LynchVote
 * @property {Player} sender - The player casting the lynch ballot.
 * @property {string} message - The explanation or reasoning behind the vote.
 * @property {{name: string}} lynching - Target name payload metadata object wrapper.
 */

/**
 * @typedef {Object} DayVotingRecord
 * @property {number} day - The current day index tracker.
 * @property {LynchVote[]} lynches - Collection of all votes cast during this phase.
 */

/**
 * @typedef {Object} Decision
 * @property {string | null} mafia - The player UUID targeted by the Mafia collectively.
 * @property {string | "Skip" | null} vigilante - The player UUID shot by the Vigilante, or explicit skip.
 * @property {string | null} doctor - The player UUID shielded by the Doctor.
 * @property {string | null} sheriff - The player UUID interrogated by the Sheriff.
 */

/**
 * @typedef {Object} RolesSettings
 * @property {number} Mafia - Total count of Mafia members in a game setup.
 * @property {number} Vigilante - Total count of Vigilantes.
 * @property {number} Doctor - Total count of Doctors.
 * @property {number} Sheriff - Total count of Sheriffs.
 */

/**
 * @typedef {Object} Settings
 * @property {RolesSettings} roles - The balance layout of roles assigned at setup.
 * @property {number} discussionTime - The duration allocated for daytime strategy discussions (in seconds).
 * @property {number} rounds - Total talk loops executing per day phase round.
 * @property {number} mafiaRounds - Total private team discussion rounds for mafia night strategy.
 */

/**
 * @typedef {Object} Lobby
 * @property {string} name - The name of the game lobby room.
 * @property {string} host - The host player's identifier.
 * @property {Player[]} players - List of all connected participants.
 * @property {boolean} started - Is the game state active.
 * @property {Chat[]} chatHistory - Historical log of game room discussions.
 * @property {Chat[]} mafiaChatHistory - Private internal communication archives for Mafia members.
 * @property {DayVotingRecord[]} votingHistory - Structural tally records of day lynch choices.
 * @property {string[][]} deathHistory - Tracks chronological timeline names of players dying each night cycle.
 * @property {number} currentDay - Tracking counter for game iteration phases.
 * @property {boolean} isNight - True if currently executing the hidden action round.
 * @property {Decision} decision - Active targets waiting to be computed at phase end.
 * @property {Player | null} vigilanteResult - Last player targeted/shot by the Vigilante.
 * @property {Player[]} sheriffResults - Array indexing historical entities cross-examined by the Sheriff.
 * @property {number} vigilanteBullets - Ammunition limits remaining for the vigilante actor.
 * @property {Player[]} doctorResults - Array tracking historical entities shielded by the Doctor.
 * @property {Player | null} currentPlayer - The current active player entity, if applicable.
 * @property {Settings} settings - Game operational timeout variables and rule layouts.
 */

export const lobbies = {};

/**
 * Generates an empty, completely calibrated core game room state object.
 * @param {string} name 
 * @param {string} host 
 * @returns {string} The unique random ID key allocated for the generated lobby maps.
 */
export function createLobby(name, host) {
    const id = uuidv4();

    lobbies[id] = {
        name: name,
        host: host,
        players: [{name: host, host: true, ai: false, model: "", isAlive: true}],
        lobbyChat: [],
        started: false,
        id: id,
        chatHistory: [],         
        mafiaChatHistory: [],
        votingHistory: [],       
        deathHistory: [],
        currentDay: 0,
        isNight: true,
        decision: {
            mafia: null,
            vigilante: null,
            sheriff: null,
            doctor: null
        },
        vigilanteResult: null,
        sheriffResults: [],
        vigilanteBullets: 1,
        doctorResults: [],
        currentPlayer: null,
        lastRequest: 0,
        settings: {
            roles: {
                Mafia: 2,
                Doctor: 1,
                Vigilante: 1,
                Sheriff: 1,
            },
            discussionTime: 30,
            rounds: 5,
            mafiaRounds: 2
        }
    };

    return id;
}

/**
 * Fetches a response from an AI or human player, respecting the room's timeout limit.
 * @param {Lobby} lobby - The active game lobby.
 * @param {Player} player - The target player acting.
 * @param {string} message - The system prompt or instruction text.
 * @param {Object|null} schema - Optional Gemini structured JSON output schema.
 * @param {Function} playerCallback - Callback function to fetch human interface input.
 * @returns {Promise<string>} The parsed object response or string from the player.
 */
export function getMessage(lobby, player, message, schema, playerCallback) {
    return new Promise((resolve, reject) => {
        const discussionSeconds = player.ai ? lobby.settings.discussionTime : Math.max(lobby.settings.discussionTime, 60);
        const timeoutMs = discussionSeconds * 1000;

        let timeoutId = setTimeout(() => {
            reject(new Error(`Time limit of ${discussionSeconds} seconds reached for player ${player.name}.`));
        }, timeoutMs + 1000);

        (async () => {
            try {
                if (player.ai) {
                    debug("Asking AI player: "+player.name)
                    const aiResponse = await send(
                        message,
                        getConfigFromSchema(player.model, schema, "action"),
                        player.model,
                        lobby
                    );
                    clearTimeout(timeoutId);
                    resolve(aiResponse);
                } else {
                    debug("Asking human player: " + player.name)
                    const humanResponse = await playerCallback(player, discussionSeconds, schema);
                    debug(`Got response from human player ${player.name}: ${humanResponse}`)
                    clearTimeout(timeoutId);
                    resolve(humanResponse);
                }
            } catch (innerError) {
                clearTimeout(timeoutId);
                reject(innerError);
            }
        })();
    });
}

/**
 * Creates a clean player schema object.
 * @param {string} name 
 * @param {string|null} model - Pass a string model ID for AI, or null/undefined for a human
 * @returns {Player}
 */
export function createPlayer(name, model, voice) {
    return {
        name: name,
        ai: !!model,
        isAlive: true,
        role: "None",
        voice: voice? voice : getDefaultVoice(),
        uuid: uuidv4(), // Fixed: Swapped duplicate name import path with unified alias name identifier
        model: model || null,
        host: false
    };
}

/**
 * Maps a standardized tracking payload interface for day vote records.
 * @param {Player} player 
 * @param {string} message 
 * @param {{name: string}} lynching 
 * @returns {LynchVote}
 */
export function createLynch(player, message, lynching) {
    return {
        sender: player,
        message,
        lynching
    };
}

/**
 * 
 * @param {Lobby} lobby 
 */
export function reset(lobby) {
    lobby.players = lobby.players.map(p => {return {
        name: p.name,
        isAlive: true,
        role: "",
        model: p.model,
        uuid:p.uuid
    }})

    lobby.chatHistory = []
    lobby.currentDay = 0
    lobby.deathHistory = []
    lobby.decision = {
        sheriff: "",
        vigilante: "",
        doctor: "",
        mafia: ""
    }
    lobby.doctorResults = []
    lobby.isNight = false;
    lobby.started = false;
    lobby.vigilanteBullets = 1;
    lobby.vigilanteResult = null;
    lobby.votingHistory = []
    lobby.sheriffResults = []
    lobby.mafiaChatHistory = []
}
import { send } from "./models.js";
import { UsernameApprovalSchema } from "./schema.js";
import { Filter } from "bad-words";
import "dotenv/config";

let onlineMode = process.env.ONLINE_MODE.includes("true");

const filter = new Filter();
const illegalWords = [
    "moderator", "mod", "game", "gamemaster", "dev", "developer", "develop",
    "reporter", "report", "owner", "mafia", "sheriff", "vigilante", "doctor",
    "protector", "townie", "town", "innocent", "system",
    "stubborn", "guilty", "anonymous", "host"
];

/**
 * Checks if a username is valid using Gemini 3.1 Flash Lite.
 * @param {string} username - The name to check.
 * @returns {Promise<{ approved: boolean, reason: string | null }>}
 */
async function isUsernameAllowed(username) {
    const prompt = `
You are the gatekeeper for a text-based social deduction multiplayer game called mafia.ai. 
Your job is to reject usernames that break game immersion or make chat logs confusing.

Analyze the username: "${username}"

Apply these strict criteria:
1. REJECT (false) if it is a plain, common English adjective (e.g., 'stubborn', 'happy', 'angry', 'silent', 'beautiful'). People are not named adjectives.
2. REJECT (false) if it is a common everyday non-noun, standalone verb, or structural word (e.g., 'Walking', 'Because', 'Through', 'Under', 'Eating').
3. REJECT (false) if it contains hidden or subtle slurs/profanity.
4. REJECT (false) if the username mimics game architecture, staff, or system roles (e.g., 'Admin', 'System', 'Moderator', 'GameMaster', 'CoordinatorOfGames', 'Narrator'). These confuse chat logs and break immersion.
5. APPROVE (true) ONLY if it functions well as a proper noun, character handle, unique tag, or cool fantasy/sci-fi noun (e.g., 'ItsMe', 'Uxlae', 'Eclipse', 'Lunar', 'ShadowViper', 'Player29').

Provide your final decision using the schema.
`;
    try {
        const responseText = await send(
            prompt,
            {
                responseMimeType: "application/json",
                responseSchema: UsernameApprovalSchema,
                temperature: 0.0
            },
            "models/gemini-3.1-flash-lite"
        );

        const result = JSON.parse(responseText);
        return { approved: result.isApproved, reason: result.reasoning || null };

    } catch (error) {
        console.error("AI name validation failed, failing open for safety:", error);
        return { approved: true, reason: null };
    }
}

export function getSafeLobbies(lobbies) {
    const lobbiesList = Object.values(lobbies || {});

    return lobbiesList.map(l => {
        return {
            name: l.name,
            host: l.host,
            id: l.id,
            settings: l.settings,
            started: l.started,
            // Inline array fallback handles uninitialized or missing player arrays defensively
            players: (l.players || []).map(p => {
                return { name: p.name, model: p.model, ai: p.ai };
            })
        };
    });
}

/**
 * 
 * @param {import("./lobby.js").Lobby} lobby 
 * @returns 
 */
export function getSafeLobby(lobby) {
    return {
        name: lobby.name,
        host: lobby.host,
        id: lobby.id,
        settings: lobby.settings,
        started: lobby.started,
        chat: lobby.chatHistory,
        players: ((lobby.players || [])).map(p => {
            return { name: p.name, model: p.model, ai: p.ai, host: p.host };
        })
    };
}

/**
 * Validates a username across 9 distinct local and AI-driven stages.
 * @param {string} username 
 * @returns {Promise<{ success: boolean, reason: string | null }>} 
 */
export async function isValidUsername(username) {
    const result = offlineValidateUsername(username);
    if (!result.success || !onlineMode) return result;

    const cleanInput = username.trim();

    // Stage 9: Final Gemini Check
    const aiResult = await isUsernameAllowed(cleanInput);
    return {
        success: aiResult.approved,
        reason: aiResult.reason
    };
}

export function offlineValidateUsername(username) {
    const cleanInput = username.trim();

    // Stage 1: Length validation
    if (cleanInput.length < 3 || cleanInput.length > 20) {
        return {
            success: false,
            reason: "The length must be between 3 and 20 characters."
        };
    }

    // Stage 2: Number-only check
    if (/^\d+$/.test(cleanInput)) {
        return {
            success: false,
            reason: "Username cannot consist only numbers."
        };
    }

    // Stage 3: Only alphanumeric words (No spaces or punctuation)
    if (/[\W_]/g.test(cleanInput)) {
        return {
            success: false,
            reason: "The username must contain only one word. (no special characters, including underscore and spaces)."
        };
    }

    // Stage 4: Profanity Language
    if (filter.isProfane(cleanInput)) {
        return {
            success: false,
            reason: "The username contains profanity language."
        };
    }

    // Stage 5: Repeated Letters (e.g., aaaa, pppppp)
    if (/(.)\1{3,}/g.test(cleanInput)) {
        return {
            success: false,
            reason: "No repeating letters allowed (4 or more times consecutively)."
        };
    }

    // Stage 6: Uppercase first actual letter (ignoring leading numbers)
    const firstLetterMatch = cleanInput.match(/[A-Za-z]/);
    if (firstLetterMatch) {
        const firstLetter = firstLetterMatch[0];
        if (firstLetter !== firstLetter.toUpperCase()) {
            return {
                success: false,
                reason: "The first letter of your name must be uppercase."
            };
        }
    }

    // Stage 7: Weird numerical positions (e.g., Pl4yer, Good99guy)
    if (!/^\d*[A-Za-z]+\d*$/.test(cleanInput)) {
        return {
            success: false,
            reason: "Numbers are only allowed at the beginning, the end, or both."
        };
    }

    // Stage 8: Block illegal words
    const rootWord = cleanInput.toLowerCase().replace(/^\d+|\d+$/g, '');

    if (illegalWords.includes(rootWord)) {
        return {
            success: false,
            reason: `The username cannot be the game-reserved word "${rootWord}".`
        };
    }

    return { success: true };
}

export function validateLobbyName(name) {
    const cleanInput = name.trim();

    // Stage 1: Length validation
    if (cleanInput.length < 3 || cleanInput.length > 20) {
        return {
            success: false,
            reason: "The lobby name length must be between 3 and 20 characters."
        };
    }

    // Stage 2: Number-only check
    if (/^\d+$/.test(cleanInput)) {
        return {
            success: false,
            reason: "Lobby name cannot consist only numbers."
        };
    }

    // Stage 3: Profanity Language
    if (filter.isProfane(cleanInput)) {
        return {
            success: false,
            reason: "The lobby name contains profanity language."
        };
    }

    // Stage 4: Repeated Letters
    if (/(.)\1{3,}/g.test(cleanInput)) {
        return {
            success: false,
            reason: "No repeating letters allowed (4 or more times consecutively)."
        };
    }

    // Stage 5: Uppercase first actual letter
    const firstLetterMatch = cleanInput.match(/[A-Za-z]/);
    if (firstLetterMatch) {
        const firstLetter = firstLetterMatch[0];
        if (firstLetter !== firstLetter.toUpperCase()) {
            return {
                success: false,
                reason: "The first letter of the lobby name must be uppercase."
            };
        }
    }

    if (!/^\d*[A-Za-z]+\d*$/.test(cleanInput)) {
        return {
            success: false,
            reason: "Numbers are only allowed at the beginning, the end, or both."
        };
    }

    return { success: true };
}
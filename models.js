import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";
import OpenAI from "openai";
import "dotenv/config";
import { ai_debug, ai_error, ai_info, ai_warn, debug, delay, error, info } from "./logger.js";

const timeout = parseFloat(process.env.GLOBAL_TIMEOUT) || 0;
const lobbyTimeout = parseFloat(process.env.TIMEOUT) || 0;

// Initialize SDK Clients
const client = new GoogleGenAI({});
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

const openrouter = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY
});

/** 
 * A lookup map for verified available models
 * @type {Object<string, {name: string, displayName: string, version: string}>}
 */
const models = {};

// Safe, asynchronous self-invoking initialization block
(async () => {
    // 1. Fetch Gemini Models
    for (let i = 0; i < 5; i++) {
        try {
            let page = await client.models.list();
            while (true) {
                for (let i = 0; i < page.pageLength; i++) {
                    const item = page.getItem(i);
                    if (item?.name) {
                        models[item.name] = {
                            name: item.name,
                            displayName: item.displayName ?? item.name,
                            version: item.version ?? "unknown"
                        };
                    }
                }
                if (typeof page.hasNextPage !== "function" || !page.hasNextPage()) break;
                page = await page.nextPage();
            }
            info(`Successfully cached ${Object.keys(models).length} Gemini models.`);
            break;
        } catch (err) {
            error("Failed to load Gemini model list during backend initialization");
        }
    }

    // 2. Fetch Groq Models
    for (let i = 0; i < 5; i++) {
        try {
            const res = await groq.models.list();
            res.data.forEach(model => {
                models["groq/" + model.id] = {
                    name: model.id,
                    displayName: `Groq: ${model.id}`,
                    version: "unknown"
                };
            });
            info(`Successfully cached ${res.data.length} Groq models.`);
            break;
        } catch (e) {
            error("Failed to get Groq models");
        }
    }

    // 4. Fetch OpenRouter Models
    for (let i = 0; i < 5; i++) {
        try {
            const res = await openrouter.models.list();
            res.data.forEach(model => {
                models["openrouter/" + model.id] = {
                    name: model.id,
                    displayName: `OpenRouter: ${model.id}`,
                    version: "unknown"
                };
            });
            info(`Successfully cached ${res.data.length} Openrouter models.`);
            break;
        } catch (e) {
            error("Failed to get OpenRouter models");
        }
    }
})();

export async function generateFullAudio(text, voice = "flux-alexis-en") {
    try {
        const response = await openrouter.audio.speech.create({
            model: "deepgram/flux-tts:free",
            input: text,
            voice: voice,
            response_format: "mp3" 
        });

        const arrayBuffer = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const base64Audio = buffer.toString("base64");

        return { buffer, base64Audio };
        
    } catch (err) {
        console.error("TTS Request Failed:", err);
    }
}

export function getModels() {
    let result = {};
    for (const key of Object.keys(models)) {
        result[key] = models[key].displayName;
    }
    return result;
}

let lastTime = performance.now();

export function getConfigFromSchema(model, schema, schemaName = "mafia_action") {
    const service = getService(model);

    if (service === "gemini") {
        return {
            responseMimeType: "application/json",
            responseSchema: schema
        };
    } else {
        // Standard OpenAI-compatible schema structure (Groq, Cerebras, OpenRouter)
        return {
            type: "json_schema",
            json_schema: {
                name: schemaName,
                strict: true,
                schema
            }
        };
    }
}

export async function send(message, config, model, lobby) {
    if (process.env.NO_QUOTA?.includes("true")) {
        ai_warn("AI prompting is disabled, please enable in the .env file.");
        return null;
    }

    // Rate limiter
    const current = performance.now();
    const delta = current - lastTime;

    if (delta < timeout) await delay(timeout - delta);

    if (lobby) {
        const lobbyDelta = current - lobby.lastRequest;
        if (lobbyDelta < lobbyTimeout) await delay(lobbyTimeout - lobbyDelta);
        lobby.lastRequest = performance.now();
    }

    lastTime = performance.now();

    let targetModel = model;
    if (!targetModel.startsWith("models/") &&
        !targetModel.startsWith("groq/") &&
        !targetModel.startsWith("cerebras/") &&
        !targetModel.startsWith("openrouter/")) {
        targetModel = `models/${targetModel}`;
    }

    ai_info("Sending to model " + targetModel + " with context:\n" + message);

    try {
        const service = getService(model);
        ai_debug("Sending to " + service);

        let responseText = null;

        if (service === "gemini") {
            const response = await client.models.generateContent({
                model: targetModel,
                contents: message,
                config: config || undefined
            });
            responseText = response.text;
        }

        if (service === "groq") {
            const actualModel = model.replace("groq/", "");
            const formattedMessage = config
                ? `${message}\n\nIMPORTANT: Return only a raw JSON object matching the requested schema.`
                : message;

            const response = await groq.chat.completions.create({
                model: actualModel,
                messages: [{ role: "user", content: formattedMessage }],
                response_format: config || undefined
            });
            responseText = response.choices[0]?.message?.content ?? null;
        }

        if (service === "openrouter") {
            const actualModel = model.replace("openrouter/", "");
            const formattedMessage = config
                ? `${message}\n\nIMPORTANT: Return only a raw JSON object matching the requested schema.`
                : message;

            const response = await openrouter.chat.completions.create({
                model: actualModel,
                messages: [{ role: "user", content: formattedMessage }],
                response_format: config || undefined
            });
            responseText = response.choices[0]?.message?.content ?? null;
        }

        ai_info("Got response:\n" + responseText);
        return responseText;

    } catch (e) {
        ai_error("Failed to call AI: " + e.message);
    }

    return null;
}

/**
 * @param {string} model 
 */
export function getService(model) {
    if (model.startsWith("groq/")) return "groq";
    if (model.startsWith("cerebras/")) return "cerebras";
    if (model.startsWith("openrouter/")) return "openrouter";
    return "gemini";
}

export function getDefaultModel() {
    return "models/gemini-3.1-flash-lite";
}
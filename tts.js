import { OpenRouter } from "@openrouter/sdk";
import { info, warn } from "./logger.js";

export const FLUX_VOICES = [
    "flux-alexis-en",
    "flux-bree-en",
    "flux-brittany-en",
    "flux-brooke-en",
    "flux-bruce-en",
    "flux-cliff-en",
    "flux-cole-en",
    "flux-colin-en",
    "flux-conor-en",
    "flux-donovan-en",
    "flux-drew-en",
    "flux-elise-en",
    "flux-gemma-en",
    "flux-haley-en",
    "flux-hannah-en",
    "flux-heather-en",
    "flux-jack-en",
    "flux-kai-en",
    "flux-kelsey-en",
    "flux-kit-en",
    "flux-maeve-en",
    "flux-marcelo-en",
    "flux-marcus-en",
    "flux-meena-en",
    "flux-meghan-en",
    "flux-miles-en",
    "flux-naveen-en",
    "flux-paige-en",
    "flux-priya-en",
    "flux-rufus-en",
    "flux-sean-en",
    "flux-sharon-en",
    "flux-sienna-en",
    "flux-tanner-en",
    "flux-wade-en",
    "flux-wes-en"
];

/**
 * Dynamically fetches all valid Flux & Aura TTS voices from Deepgram
 * @returns {string[]} Array of voice strings (e.g., ["flux-alexis-en", "flux-orion-en"])
 */
export function getVoices() {
    return FLUX_VOICES
}

export function getDefaultVoice() {
    return "flux-alexis-en"
}

export async function streamSpeechToClient(text, voice, clientSocket) {
    const openrouter = new OpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });

    const stream = await openrouter.tts.createSpeech({
        speechRequest: {
            model: "deepgram/flux-tts:free",
            input: text,
            voice: voice,
            response_format: "pcm" // Request raw PCM instead of mp3
        }
    });

    const reader = stream.getReader();
    clientSocket.emit("audio_start", { sampleRate: 24000 }); // Pass sample rate

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        // Send exact sliced ArrayBuffer chunk
        const chunkBuffer = value.buffer.slice(
            value.byteOffset,
            value.byteOffset + value.byteLength
        );
        clientSocket.emit("audio_chunk", chunkBuffer);
    }

    clientSocket.emit("audio_end");
}
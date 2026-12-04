import { createWriteStream } from "fs";

const now = new Date();
const year = now.getFullYear();
const month = String(now.getMonth() + 1).padStart(2, '0');
const date = String(now.getDate()).padStart(2, '0');
const hours = String(now.getHours()).padStart(2, '0');
const minutes = String(now.getMinutes()).padStart(2, '0');

const logName = `log-${year}-${month}-${date}-${hours}-${minutes}.txt`;
const main = createWriteStream("logs/"+logName);
const ai = createWriteStream("logs/ai-" + logName);

function stamp(level) {
    const current = new Date();
    const h = String(current.getHours()).padStart(2, '0');
    const m = String(current.getMinutes()).padStart(2, '0');
    const s = String(current.getSeconds()).padStart(2, '0');
    const ms = String(current.getMilliseconds()).padStart(3, '0');

    return `[${h}:${m}:${s}:${ms}] [Logger/${level.toUpperCase()}]`;
}

export const LEVEL = {
    Info: "info",
    Error: "error",
    Debug: "debug",
    Warn: "warn",
    Trace: "trace"
};

function writeLog(stream, level, message, cons) {
    const log = `${stamp(level)}: ${message}`
    if (cons) console.log(log)
    stream.write(log + "\n");
}

// Main Logger Exports
export const info = (msg) =>  writeLog(main, LEVEL.Info, msg, true);
export const warn = (msg) =>  writeLog(main, LEVEL.Warn, msg, true);
export const error = (msg) => writeLog(main, LEVEL.Error, msg, true);
export const trace = (msg) => writeLog(main, LEVEL.Trace, msg, true);
export const debug = (msg) => writeLog(main, LEVEL.Debug, msg, true);

// AI Logger Exports
export const ai_info = (msg) => writeLog(ai, LEVEL.Info, msg);
export const ai_warn = (msg) => writeLog(ai, LEVEL.Warn, msg);
export const ai_error = (msg) => writeLog(ai, LEVEL.Error, msg);
export const ai_debug = (msg) => writeLog(ai, LEVEL.Debug, msg);

export function end() {
    info("Main logging ended.");
    main.end();

    ai_info("AI logging ended.");
    ai.end();
}

export function delay(ms) {
    return new Promise((resolve, reject) => {
        setTimeout(resolve, ms)
    })
}
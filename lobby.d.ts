export interface Player {
    uuid: string;
    name: string;
    role: "Mafia" | "Doctor" | "Sheriff" | "Vigilante" | "Townie" | "None";
    ai: boolean;
    isAlive: boolean; 
    model: string
    voice: string
}

export interface Message {
    sender: string;
    message: string;
}

export interface Chat {
    day: number;
    phase: "Day" | "Night"; 
    chat: Message[];
}

export interface Decision {
    mafia: string | null;
    vigilante: string | "Skip" | null;
    doctor: string | null;
    sheriff: string | null;
}

export interface RolesSettings {
    Mafia: number
    Vigilante: number
    Doctor: number
    Sheriff: number
}

export interface Settings {
    roles: RolesSettings
    discussionTime: number
    rounds: number
    mafiaRounds: number
}

export interface Lynch {
    sender: Player;
    message: string;
    lynching: Player;
}

export interface DayLynch {
    lynches: Lynch[]
}

export interface Lobby {
    name: string;
    host: string;
    players: Player[];
    lobbyChat: Message[];
    started: boolean;
    chatHistory: Chat[];
    mafiaChatHistory: Chat[];
    deathHistory: string[][]
    vigilanteResult: Player | undefined;
    sheriffResults: Player[];
    doctorResults: Player[];
    votingHistory: Lynch[][]
    id: string;
    vigilanteBullets: number
    currentDay: number;
    isNight: boolean;
    decision: Decision;
    currentPlayer: Player | null;
    settings: Settings;
    timeout: number;
    lastRequest: number;
}

export declare const lobbies: Record<string, Lobby>;

export function createLobby(name: string, host: string): string;
export function getMessage(lobby: Lobby, player: Player, message: string, schema: any, playerCallback: Function): Promise<string>;
export function createLynch(sender: Player, message: string, lynching: Player): Lynch
export function createPlayer(name: string, model: string?, voice: string?): Player
export function reset(lobby: Lobby): void
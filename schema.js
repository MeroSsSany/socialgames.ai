// ============= LOGIN VALIDATION =============
export const UsernameApprovalSchema = {
    type: "object",
    properties: {
        isApproved: { type: "boolean" },
        reasoning: { type: "string" }
    },
    required: ["isApproved", "reasoning"],
    additionalProperties: false
};

// ================ DISCUSSION ================
export const Discussion = (valid) => ({
    type: "object",
    properties: {
        public: {
            type: "string",
            description: "What will you say to the public group chat? (Leave completely empty to stay silent)"
        },
        internalThinking: {
            type: "string",
            description: "Your private, strategic reasoning for saying this."
        },
        directedTo: {
            type: "string",
            description: `Which player are you addressing? Must be one of: ${valid.join(", ")}, or 'None'.`
        }
    },
    required: ["public", "internalThinking", "directedTo"],
    additionalProperties: false
});

export const MafiaDiscussion = {
    type: "object",
    properties: {
        toTeamMembers: {
            type: "string",
            description: "What will you say exclusively to your fellow Mafia teammates in the secret chat?"
        },
        internalThinking: {
            type: "string",
            description: "Your private reasoning for this strategy. WILL NOT BE BROADCASTED"
        }
    },
    required: ["toTeamMembers", "internalThinking"],
    additionalProperties: false
};

export const DirectAccusation = (valid) => ({
    type: "object",
    properties: {
        accused: {
            type: "string",
            enum: [...valid, "None"],
            description: "Which player is this message directly addressing, asking a question to, responding to, or accusing? Select 'None' if this message is addressed to everyone."
        }
    },
    required: ["accused"],
    additionalProperties: false
});

// ============== VOTING & ELIMINATIONS ==============
export const Lynch = (names) => {
    const validChoices = [...names, "Abstain"];

    return {
        type: "object",
        properties: {
            toVote: {
                type: "string",
                enum: validChoices,
                description: "Which player should you lynch today? (Select 'Abstain' to skip voting)"
            },
            reasoning: {
                type: "string",
                description: "What will you publicly tell the town to justify your vote? This message is broadcast to everyone. Do NOT reveal hidden role information or any private knowledge."
            }
        },
        required: ["toVote", "reasoning"],
        additionalProperties: false
    };
};

export const Kill = (names) => ({
    type: "object",
    properties: {
        toKill: {
            type: "string",
            enum: names,
            description: "Which player should you collectively target to kill tonight?"
        },
        reasoning: {
            type: "string",
            description: "Why do you want to eliminate this specific player?"
        }
    },
    required: ["toKill", "reasoning"],
    additionalProperties: false
});

// ================= NIGHT ACTIONS =================
export const Doctor = (names) => ({
    type: "object",
    properties: {
        toProtect: {
            type: "string",
            enum: names,
            description: "Which player should you shield from attack tonight?"
        },
        reasoning: {
            type: "string",
            description: "Why do you want to protect this player?"
        }
    },
    required: ["toProtect", "reasoning"],
    additionalProperties: false
});

export const Sheriff = (names) => ({
    type: "object",
    properties: {
        interrogate: {
            type: "string",
            enum: names,
            description: "Which player should you investigate tonight to discover their alignment?"
        },
        reasoning: {
            type: "string",
            description: "Why do you want to interrogate this player?"
        }
    },
    required: ["interrogate", "reasoning"],
    additionalProperties: false
});

export const Vigilante = (names) => {
    const validChoices = [...names, "Skip"];

    return {
        type: "object",
        properties: {
            toShoot: {
                type: "string",
                enum: validChoices,
                description: "Which player will you shoot tonight? (Select 'Skip' if you want to save your single bullet)"
            },
            reasoning: {
                type: "string",
                description: "Provide your strategic reasoning. If skipping, state your reasons for saving the bullet."
            }
        },
        required: ["toShoot", "reasoning"],
        additionalProperties: false
    };
};
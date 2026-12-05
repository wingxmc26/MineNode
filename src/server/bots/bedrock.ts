import { createClient } from "bedrock-protocol";
import type { BotConfig } from "../types.js";

// Native Bedrock connection. bedrock-protocol handles protocol keep-alives.
// Movement/blocks are intentionally not simulated here: Bedrock player_auth_input
// must be version-correct and should be added only after testing against target versions.
export function createBedrockBot(config: BotConfig) {
  return createClient({
    host: config.host, port: config.port, username: config.username,
    offline: config.auth !== "microsoft",
    version: (config.version || undefined) as any,
    profilesFolder: process.env.BEDROCK_PROFILES_DIR || "./data/bedrock-profiles"
  });
}

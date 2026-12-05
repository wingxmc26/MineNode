import mineflayer, { type Bot } from "mineflayer";
import type { BotConfig } from "../types.js";

export function createJavaBot(config: BotConfig): Bot {
  const options: Parameters<typeof mineflayer.createBot>[0] = {
    host: config.host, port: config.port, username: config.username,
    version: config.version || false,
    auth: config.auth === "microsoft" ? "microsoft" : "offline",
    hideErrors: false
  };
  return mineflayer.createBot(options);
}

import fs from "node:fs";
import path from "node:path";
import type { BotConfig } from "./types.js";

const dataDir = path.resolve(process.env.DATA_DIR || "./data");
const file = path.join(dataDir, "bots.json");
function ensure() { fs.mkdirSync(dataDir, { recursive: true }); if (!fs.existsSync(file)) fs.writeFileSync(file, "[]", "utf8"); }
export function readBots(): BotConfig[] {
  ensure();
  try { const parsed = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(parsed) ? parsed : []; }
  catch { return []; }
}
export function writeBots(bots: BotConfig[]) {
  ensure();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(bots, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
export function upsertBot(bot: BotConfig) {
  const bots = readBots(); const index = bots.findIndex(b => b.id === bot.id);
  if (index >= 0) bots[index] = bot; else bots.push(bot);
  writeBots(bots);
}
export function removeBot(id: string) { writeBots(readBots().filter(b => b.id !== id)); }

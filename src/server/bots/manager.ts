import { nanoid } from "nanoid";
import { createJavaBot } from "./java.js";
import { createBedrockBot } from "./bedrock.js";
import { readBots, upsertBot, removeBot } from "../store.js";
import type { BotConfig, BotSnapshot, BotStatus, LogEntry } from "../types.js";

type Runtime = {
  config: BotConfig; status: BotStatus; startedAt?: number; lastError?: string;
  client?: any; timer?: NodeJS.Timeout; reconnectTimer?: NodeJS.Timeout;
  busy: boolean; logs: LogEntry[];
};
type Listener = (event: { type: string; botId?: string; data?: unknown }) => void;
const runtimes = new Map<string, Runtime>();
const listeners = new Set<Listener>();
const maxBots = Math.max(1, Number(process.env.MAX_RUNNING_BOTS || 5));

function emit(type: string, botId?: string, data?: unknown) { for (const fn of listeners) fn({ type, botId, data }); }
function log(rt: Runtime, level: LogEntry["level"], message: string) {
  const entry: LogEntry = { id: nanoid(8), botId: rt.config.id, at: Date.now(), level, message: String(message).slice(0, 2000) };
  rt.logs.push(entry); if (rt.logs.length > 300) rt.logs.shift();
  emit("log", rt.config.id, entry);
}
function runtime(config: BotConfig): Runtime {
  let rt = runtimes.get(config.id);
  if (!rt) { rt = { config, status: "offline", busy: false, logs: [] }; runtimes.set(config.id, rt); }
  rt.config = config; return rt;
}
function snapshot(rt: Runtime): BotSnapshot {
  return { ...rt.config, status: rt.status, uptimeSeconds: rt.startedAt && rt.status === "online" ? Math.floor((Date.now()-rt.startedAt)/1000) : 0, lastError: rt.lastError };
}
export function subscribe(fn: Listener) { listeners.add(fn); return () => listeners.delete(fn); }
export function listSnapshots() {
  return readBots().map(c => snapshot(runtime(c)));
}
export function getLogs(id: string) { return runtimeFor(id).logs; }
function runtimeFor(id: string) {
  const config = readBots().find(b => b.id === id);
  if (!config) throw new Error("Bot not found");
  return runtime(config);
}
function cleanup(rt: Runtime) {
  if (rt.timer) clearInterval(rt.timer);
  if (rt.reconnectTimer) clearTimeout(rt.reconnectTimer);
  rt.timer = undefined; rt.reconnectTimer = undefined; rt.busy = false;
}
function scheduleReconnect(rt: Runtime) {
  if (!rt.config.autoReconnect || rt.reconnectTimer) return;
  rt.status = "reconnecting"; emit("status", rt.config.id, snapshot(rt));
  rt.reconnectTimer = setTimeout(() => { rt.reconnectTimer = undefined; void startBot(rt.config.id, true); }, Math.max(5, rt.config.reconnectDelaySeconds) * 1000);
}
function attachJava(rt: Runtime, bot: any) {
  bot.on("login", () => { rt.status = "online"; rt.startedAt = Date.now(); rt.lastError = undefined; log(rt, "info", "Connected to Java server"); emit("status", rt.config.id, snapshot(rt)); startAfk(rt); });
  bot.on("spawn", () => log(rt, "info", "Player spawned in world"));
  bot.on("message", (json: any) => { const text = json?.toString?.() ?? String(json); log(rt, "chat", text); });
  bot.on("kicked", (reason: any) => log(rt, "warn", `Kicked: ${String(reason)}`));
  bot.on("end", (reason: any) => { cleanup(rt); rt.client = undefined; rt.status = "offline"; log(rt, "warn", `Disconnected: ${String(reason || "connection ended")}`); emit("status", rt.config.id, snapshot(rt)); scheduleReconnect(rt); });
  bot.on("error", (err: Error) => { rt.lastError = err.message; log(rt, "error", err.message); emit("status", rt.config.id, snapshot(rt)); });
}
function attachBedrock(rt: Runtime, client: any) {
  client.on("join", () => { rt.status = "online"; rt.startedAt = Date.now(); rt.lastError = undefined; log(rt, "info", "Connected to Bedrock server"); emit("status", rt.config.id, snapshot(rt)); });
  client.on("text", (packet: any) => log(rt, "chat", packet?.message || JSON.stringify(packet)));
  client.on("disconnect", (packet: any) => { cleanup(rt); rt.client = undefined; rt.status = "offline"; log(rt, "warn", `Disconnected: ${JSON.stringify(packet || {})}`); emit("status", rt.config.id, snapshot(rt)); scheduleReconnect(rt); });
  client.on("error", (err: Error) => { rt.lastError = err.message; log(rt, "error", err.message); emit("status", rt.config.id, snapshot(rt)); });
  client.on("close", () => { if (rt.status !== "offline") { cleanup(rt); rt.client = undefined; rt.status = "offline"; emit("status", rt.config.id, snapshot(rt)); scheduleReconnect(rt); } });
}
export async function startBot(id: string, reconnect = false) {
  const rt = runtimeFor(id);
  if (rt.status === "online" || rt.status === "connecting") return snapshot(rt);
  const running = [...runtimes.values()].filter(r => r.status === "online" || r.status === "connecting").length;
  if (running >= maxBots) throw new Error(`Running bot limit reached (${maxBots})`);
  cleanup(rt); rt.status = reconnect ? "reconnecting" : "connecting"; rt.lastError = undefined;
  emit("status", id, snapshot(rt)); log(rt, "info", `Connecting to ${rt.config.host}:${rt.config.port}...`);
  try {
    if (rt.config.edition === "java") {
      const bot = createJavaBot(rt.config); rt.client = bot; attachJava(rt, bot);
    } else {
      if (rt.config.auth === "microsoft") throw new Error("Bedrock Microsoft/Xbox authentication is not enabled in this starter. Use a tested device-code/Xbox profile flow before enabling it.");
      const client = createBedrockBot(rt.config); rt.client = client; attachBedrock(rt, client);
    }
  } catch (error) {
    rt.status = "error"; rt.lastError = error instanceof Error ? error.message : String(error);
    log(rt, "error", rt.lastError); emit("status", id, snapshot(rt)); throw error;
  }
  return snapshot(rt);
}
export async function stopBot(id: string) {
  const rt = runtimeFor(id); cleanup(rt);
  const client = rt.client; rt.client = undefined; rt.status = "offline";
  try { client?.quit?.("Stopped from BlockPilot"); client?.close?.(); } catch {}
  log(rt, "info", "Bot stopped"); emit("status", id, snapshot(rt)); return snapshot(rt);
}
export function sendChat(id: string, message: string) {
  const rt = runtimeFor(id);
  if (rt.status !== "online" || !rt.client) throw new Error("Bot is not online");
  if (!message.trim() || message.length > 256) throw new Error("Message must be 1–256 characters");
  if (rt.config.edition === "java") rt.client.chat(message);
  else rt.client.queue("text", { type: "chat", needs_translation: false, source_name: rt.config.username, xuid: "", platform_chat_id: "", message });
  log(rt, "chat", `> ${message}`);
}
function startAfk(rt: Runtime) {
  if (rt.config.edition !== "java" || !rt.config.afk) {
    if (rt.config.edition === "bedrock") log(rt, "warn", "Bedrock movement AFK actions are not enabled in this build; connection and chat are available.");
    return;
  }
  const bot = rt.client; const cfg = rt.config.afk;
  const interval = Math.max(5, cfg.intervalSeconds) * 1000;
  const states = ["forward", "back", "left", "right"] as const;
  rt.timer = setInterval(async () => {
    if (rt.status !== "online" || rt.busy || !bot?.entity) return;
    rt.busy = true;
    try {
      const choice = Math.floor(Math.random() * 5);
      if (cfg.walking && choice === 0) {
        const direction = states[Math.floor(Math.random()*states.length)];
        bot.setControlState(direction, true); await new Promise(r => setTimeout(r, 900 + Math.random()*900)); bot.setControlState(direction, false);
      } else if (cfg.jumping && choice === 1) {
        bot.setControlState("jump", true); await new Promise(r => setTimeout(r, 350)); bot.setControlState("jump", false);
      } else if (cfg.sneaking && choice === 2) {
        bot.setControlState("sneak", true); await new Promise(r => setTimeout(r, 1000)); bot.setControlState("sneak", false);
      } else if (cfg.looking && choice === 3) {
        await bot.look(bot.entity.yaw + (Math.random()-.5)*2.2, (Math.random()-.5)*.5, true);
      } else if (cfg.blockBreaking && choice === 4 && cfg.blockName) {
        const block = bot.findBlock({ matching: (b: any) => b?.name === cfg.blockName, maxDistance: 3 });
        if (block && bot.can digBlock(block)) await bot.dig(block, true);
      }
    } catch (err) { log(rt, "warn", `AFK action skipped: ${err instanceof Error ? err.message : String(err)}`); }
    finally { rt.busy = false; }
  }, interval);
}
export function createBot(input: Omit<BotConfig, "id"|"createdAt">) {
  const config: BotConfig = { ...input, id: nanoid(12), createdAt: Date.now() };
  upsertBot(config); runtime(config); emit("bots", config.id, snapshot(runtime(config))); return snapshot(runtime(config));
}
export function updateBot(id: string, input: Omit<BotConfig, "id"|"createdAt">) {
  const rt = runtimeFor(id);
  if (rt.status !== "offline") throw new Error("Stop the bot before editing its configuration");
  const config: BotConfig = { ...input, id, createdAt: rt.config.createdAt };
  upsertBot(config); rt.config = config; emit("bots", id, snapshot(rt)); return snapshot(rt);
}
export async function deleteBot(id: string) {
  const rt = runtimeFor(id); if (rt.status !== "offline") await stopBot(id);
  removeBot(id); runtimes.delete(id); emit("bots", id, null);
}
export async function stopAll() { for (const rt of runtimes.values()) if (rt.status !== "offline") await stopBot(rt.config.id); }

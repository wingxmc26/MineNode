import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import { WebSocketServer } from "ws";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { clearSession, isAuthenticated, requireAuth, setSession } from "./auth/session.js";
import { createBot, deleteBot, getLogs, listSnapshots, sendChat, startBot, stopAll, stopBot, subscribe, updateBot } from "./bots/manager.js";

const app = express(); const server = createServer(app);
const port = Number(process.env.PORT || 3000);
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword || adminPassword === "change-this-password") console.warn("WARNING: Set a strong ADMIN_PASSWORD before public deployment.");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: false }));
app.use(express.json({ limit: "32kb" }));
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "blockpilot", at: Date.now() }));
app.post("/api/login", (req, res) => {
  if (!adminPassword) return res.status(503).json({ error: "ADMIN_PASSWORD is not configured" });
  const password = String(req.body?.password || "");
  const a = Buffer.from(password); const b = Buffer.from(adminPassword);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Incorrect password" });
  setSession(res); res.json({ ok: true });
});
app.post("/api/logout", (_req, res) => { clearSession(res); res.json({ ok: true }); });
app.get("/api/session", (req, res) => res.json({ authenticated: isAuthenticated(req) }));
app.use("/api", requireAuth);
app.get("/api/bots", (_req, res) => res.json(listSnapshots()));
app.get("/api/bots/:id/logs", (req, res) => { try { res.json(getLogs(req.params.id)); } catch (e) { res.status(404).json({ error: (e as Error).message }); } });

const afkSchema = z.object({
  walking: z.boolean().default(true), jumping: z.boolean().default(true), sneaking: z.boolean().default(false),
  looking: z.boolean().default(true), blockBreaking: z.boolean().default(false),
  blockName: z.string().max(64).default(""), intervalSeconds: z.number().int().min(5).max(3600).default(30)
});
const configSchema = z.object({
  name: z.string().trim().min(1).max(32), edition: z.enum(["java","bedrock"]),
  host: z.string().trim().min(1).max(253), port: z.number().int().min(1).max(65535),
  username: z.string().trim().min(1).max(32), version: z.string().max(32).optional().default(""),
  auth: z.enum(["offline","microsoft"]), afk: afkSchema,
  autoReconnect: z.boolean().default(true), reconnectDelaySeconds: z.number().int().min(5).max(600).default(20)
});
app.post("/api/bots", (req, res) => {
  const parsed = configSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid configuration" });
  try { res.status(201).json(createBot(parsed.data)); } catch (e) { res.status(400).json({ error: (e as Error).message }); }
});
app.put("/api/bots/:id", (req, res) => {
  const parsed = configSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid configuration" });
  try { res.json(updateBot(req.params.id, parsed.data)); } catch (e) { res.status(400).json({ error: (e as Error).message }); }
});
app.delete("/api/bots/:id", async (req, res) => { try { await deleteBot(req.params.id); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
app.post("/api/bots/:id/start", async (req, res) => { try { res.json(await startBot(req.params.id)); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
app.post("/api/bots/:id/stop", async (req, res) => { try { res.json(await stopBot(req.params.id)); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
app.post("/api/bots/:id/chat", (req, res) => { try { sendChat(req.params.id, String(req.body?.message || "")); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });

const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (req.url !== "/ws" || !isAuthenticated({ headers: req.headers } as any)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
});
wss.on("connection", ws => {
  ws.send(JSON.stringify({ type: "snapshot", data: listSnapshots() }));
  const unsubscribe = subscribe(event => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event)); });
  ws.on("close", unsubscribe);
});
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(currentDir, "../../dist");
app.use(express.static(staticDir));
app.get("*", (_req, res) => res.sendFile(path.join(staticDir, "index.html")));
server.listen(port, process.env.HOST || "0.0.0.0", () => console.log(`BlockPilot listening on ${port}`));
process.on("SIGTERM", () => { void stopAll().finally(() => server.close()); });
process.on("SIGINT", () => { void stopAll().finally(() => server.close()); });

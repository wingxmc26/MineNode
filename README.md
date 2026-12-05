# BlockHost – Minecraft bot hosting
React + Tailwind dashboard, Express + WebSocket backend, Mineflayer (Java) and bedrock-protocol (Bedrock). Bots run in the backend process, independent of the browser.

## Run
```
npm install
cp .env.example .env   # set ADMIN_PASSWORD and SESSION_SECRET, then export them (or use your host's env UI)
npm run dev            # UI http://localhost:5173, API :3001
npm run build && npm start   # production, single process on $PORT
```
Auth: single admin password -> signed HttpOnly cookie (also required for WebSocket). Rate-limited. Nothing secret lives in the frontend.

## Engines
- **Java direct**: Mineflayer. Full chat + AFK (walk/jump/sneak/look/break blocks).
- **Java via Geyser**: Geyser listens on a Java port too, so use the *Java* edition against it. Bedrock clients joining Geyser are not what this bot is.
- **Bedrock native**: bedrock-protocol on UDP (default 19132). Chat only; AFK movement is not implemented and is disabled with a console note.
- **Microsoft auth**: device-code flow. Start the bot, read the code in the Console, sign in at the URL shown. Tokens are cached on the server under `DATA_DIR/auth/<botId>` (never sent to the browser or logged).
- Offline mode only works on servers that allow it. No AFK-bypass guarantees; follow server rules.

## Railway
1. Push to GitHub, New Project -> Deploy from repo. `railway.json` sets build/start/health check.
2. Add a Volume mounted at `/data`. Variables: `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATA_DIR=/data`, `NODE_ENV=production`.
3. Generate a domain. WebSockets work by default.

## Render
1. New -> Blueprint from the repo (`render.yaml`), or a Web Service with build `npm ci && npm run build`, start `npm start`, health check `/health`.
2. Attach a disk at `/data`; set `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATA_DIR=/data`.
3. Use a paid instance: free instances sleep, and Background Workers have no HTTP so they can't serve the UI/WebSocket. Persistent disks need a paid plan.

## GitHub
`git init && git add . && git commit -m init && git branch -M main && git remote add origin <url> && git push -u origin main`

## Notes
Storage is a JSON file (atomic writes) so no native modules are needed; this suits one instance. Run a single replica.

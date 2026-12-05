# BlockPilot — Minecraft Bot Hosting

A self-hosted dashboard for managing multiple Minecraft bot sessions.

## Current implementation

- React + TypeScript + Vite dashboard
- Express API and authenticated WebSocket updates
- Admin-password login with signed HTTP-only session cookie
- Persistent bot configurations in `DATA_DIR/bots.json`
- Multiple independent bot sessions with a configurable concurrent limit
- Java Edition via Mineflayer (offline and Microsoft auth mode)
- Native Bedrock connection via `bedrock-protocol` (offline mode in this starter)
- Per-bot logs, chat sending, start/stop/delete/edit
- Java AFK: walking, jumping, sneaking, looking and optional exact block-name digging
- Auto reconnect and graceful process shutdown
- Railway and Render deployment notes

## Important protocol limitations

Java and Bedrock are different protocols. This project uses separate connection adapters.

- Java Microsoft login uses Mineflayer's Microsoft auth flow and may open a device-code/login flow in the service logs on first authentication. Test this in a private deployment before relying on it.
- Bedrock offline connection is implemented. Microsoft/Xbox Bedrock authentication is deliberately rejected until a tested device-code/Xbox profile flow is configured. Do not treat the UI option as proof of Bedrock Microsoft support.
- Bedrock connection and chat are implemented, but movement/AFK controls are not enabled in this starter. Bedrock movement requires version-correct `player_auth_input` packets and must be validated against the server protocol version.
- Java block breaking is opt-in, searches only for the exact configured block name within 3 blocks, and may be rejected by server permissions/protection plugins.
- AFK automation does not guarantee a server will keep a player online. Follow the server's rules.

## Requirements

- Node.js 22+
- npm
- A persistent Node service/worker for long-running bot sessions

## Local development

```bash
cp .env.example .env
# Set ADMIN_PASSWORD and SESSION_SECRET in .env
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` and `/ws` to the backend on port 3000.

## Production build

```bash
npm install
npm run build
npm start
```

The production server serves the built frontend from `dist/`.

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `ADMIN_PASSWORD` | Yes | Dashboard login password |
| `SESSION_SECRET` | Yes | Random secret, minimum 32 characters recommended |
| `PORT` | No | HTTP port (default 3000) |
| `HOST` | No | Bind host (default 0.0.0.0) |
| `DATA_DIR` | Recommended | Persistent data directory |
| `MAX_RUNNING_BOTS` | No | Concurrent bot limit (default 5) |
| `BEDROCK_PROFILES_DIR` | No | Bedrock profile storage directory |

## Railway

1. Push this repository to GitHub.
2. Create a Railway project and deploy the GitHub repository.
3. Add variables: `ADMIN_PASSWORD`, `SESSION_SECRET`, `MAX_RUNNING_BOTS`, `DATA_DIR=/data`.
4. Add a Railway Volume mounted at `/data` so bot configurations and authentication profiles persist.
5. Build command: `npm install && npm run build`.
6. Start command: `npm start`.
7. Keep the service running (do not use a sleeping/free web-service configuration for 24/7 bot sessions).
8. Health check path: `/api/health`.

## Render

For the most reliable setup, use a paid Background Worker for the bot process. This starter currently serves the dashboard and bot engine from one Node process, so deploy it as a paid Web Service if you want the dashboard on the same service.

1. Connect the GitHub repository.
2. Runtime: Node.
3. Build command: `npm install && npm run build`.
4. Start command: `npm start`.
5. Add `ADMIN_PASSWORD`, `SESSION_SECRET`, `MAX_RUNNING_BOTS`, `DATA_DIR=/data`.
6. Attach a persistent disk mounted at `/data` (available on supported paid service types).
7. Health check path: `/api/health`.

Render free web services sleep when idle and are not suitable for guaranteed 24/7 bot sessions. A separate worker + dashboard split is a future deployment architecture; this repo uses a single combined service.

## Security notes

- Change both secrets before exposing the service publicly.
- Use HTTPS in production.
- Keep `.env` out of Git.
- The console accepts Minecraft chat text only; it does not expose host shell execution.
- Do not share the admin password.
- This starter is a single-admin panel. It is not a multi-tenant SaaS platform.
- Add persistent, encrypted token storage and a dedicated OAuth callback flow before using Microsoft accounts at scale.

## Troubleshooting

- If the Java bot cannot connect, verify host, port, server version, auth mode and server whitelist.
- If Microsoft auth is used, inspect service logs for the first-login device flow.
- If a Bedrock server is behind Geyser, connect using the Geyser Bedrock listener port for native Bedrock mode; Java bots connect to the Java listener.
- Check `/api/health` to verify the web process is running.
- Check bot-specific console logs for protocol errors.

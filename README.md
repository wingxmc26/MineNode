# MineNode

Private Minecraft bot-hosting control panel with multi-code workspace isolation and a Master Admin control center.

## Stack
- React 19 + TypeScript + Vite
- Express + Socket.IO
- Mineflayer bot runtime
- JSON-backed persistent server store (`DATA_DIR`, Railway Volume required)
- Signed access-code sessions; no website account registration or Firebase

## Local development
1. `npm install`
2. Copy `.env.example` to `.env` and set `ACCESS_CODES`, `MASTER_ADMIN_CODE`, `SESSION_SECRET`, `WORKSPACE_ID_SECRET`, and `SECRETS_KEY`.
3. `npm run dev`

## Railway
See [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md). Mount a Railway Volume at `/data`.

## Access model
- Each value in `ACCESS_CODES` opens an isolated workspace.
- `MASTER_ADMIN_CODE` opens the Master Admin workspace and can manage all workspaces.
- Website login is independent of Microsoft authentication used by Minecraft bots.

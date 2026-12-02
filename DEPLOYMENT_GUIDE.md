# MineNode Deployment Guide

MineNode uses private access codes, isolated workspaces, and a local persistent JSON data store. Firebase and public account registration are not used.

## Railway deployment

1. Push this updated project to GitHub and deploy it as a Railway service.
2. Set Build Command to `npm install && npm run build` and Start Command to `npm start`.
3. Add a Railway Volume and mount it at `/data`. This is required to preserve workspace data, bot profiles, settings, statistics, and uploaded feature packages across redeploys.
4. Set the variables below.
5. Set the health check path to `/health`.

## Required Railway Variables

```env
ACCESS_CODES=YOUR_CODE_ONE,YOUR_CODE_TWO
MASTER_ADMIN_CODE=YOUR_PRIVATE_MASTER_CODE
SESSION_SECRET=YOUR_LONG_RANDOM_SESSION_SIGNING_SECRET
WORKSPACE_ID_SECRET=YOUR_LONG_RANDOM_WORKSPACE_ID_SECRET
SECRETS_KEY=YOUR_LONG_RANDOM_ENCRYPTION_KEY
DATA_DIR=/data
NODE_ENV=production
```

- `ACCESS_CODES`: comma-separated user/workspace access codes. Every code maps to a separate workspace.
- `MASTER_ADMIN_CODE`: separate master key. It can inspect and manage all workspaces. Never share it.
- `SESSION_SECRET`: stable random secret used to sign access sessions. Changing it invalidates all sessions.
- `WORKSPACE_ID_SECRET`: stable random secret used to derive opaque workspace IDs from access codes. Never change it after workspaces are created, or existing workspace data will no longer map to those codes.
- `SECRETS_KEY`: stable random key used to encrypt bot passwords, Discord webhooks, and feature secrets. Changing it makes previously encrypted secrets unreadable.
- `DATA_DIR`: must point to the mounted persistent volume.
- `PORT`: Railway supplies this automatically; default is 3000.

Generate strong secrets locally with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Do not commit real codes or secrets to GitHub.

## Access-code management

Add or remove workspace codes by editing `ACCESS_CODES` in Railway Variables and redeploying. Existing sessions for removed codes are rejected on their next API request. The Master Admin dashboard can rename or disable a workspace. A disabled workspace remains disabled until re-enabled by Master Admin.

## Data and security notes

- Each access code gets a separate workspace ID derived server-side; bots, configurations, logs, and settings are scoped to that workspace.
- Browser storage only retains the signed session token. The source access code is not saved in browser storage.
- Server-side persistent storage is necessary for bot processes and cross-device access. Without a Railway Volume, `/data` may be ephemeral and data can be lost on redeploy.
- Microsoft authentication is only for Minecraft bot accounts; it is not website login. Microsoft device-auth tokens are stored under `AUTH_CACHE_DIR`. Mount that directory persistently if you want to avoid re-authorizing after redeploys.
- Do not use short, guessable access codes in production. Use long random values and rotate them if exposed.

## Existing features

Minecraft bot lifecycle management, Microsoft bot authentication, live console, reconnect handling, scheduling, Discord alerts, custom feature runtime/marketplace, support inbox, admin overview, platform settings, and documentation remain part of the project.

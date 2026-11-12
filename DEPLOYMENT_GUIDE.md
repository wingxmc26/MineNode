# MineNode Deployment Guide

MineNode is designed to be "one-click" deployable on Render and Railway. Follow these instructions to set up your Minecraft Bot Hosting instance.

## 1. Firebase Setup (Required)
To persist bot profiles and features across server restarts, you MUST have a Firebase project.
1. Create a project at [Firebase Console](https://console.firebase.google.com/).
2. Enable **Firestore Database** in native mode.
3. Enable **Firebase Storage**.
4. Enable **Google Authentication** in the Auth section.
5. **Authorize your domain** (CRITICAL):
   - Go to Authentication -> Settings -> Authorized Domains.
   - Click "Add Domain".
   - Add your Render URL: `minenode.onrender.com`.
   - Add your Railway URL if applicable.
6. Generate a **Service Account Key** (**required in production** - without it the server cannot verify logins or reach Firestore):
   - Go to Project Settings -> Service Accounts.
   - Click "Generate new private key".
   - Convert the JSON to a single-line string for use in environment variables.
7. Deploy the security rules: `firebase deploy --only firestore:rules`. All writes go through the MineNode server; the rules only let users read their own documents.
8. (Recommended) In Authentication -> Templates, customise the password-reset and email-verification emails.

---

## 2. Render Deployment
Render is excellent for "Web Services". Note that on the free tier, the service will sleep after 15 minutes of inactivity. Bots will only stay online while the server is awake.

### Steps:
1. **New Web Service**: Connect your GitHub repository.
2. **Runtime**: `Node`.
3. **Build Command**: `npm install && npm run build` (The app can auto-build, but this is faster).
4. **Start Command**: `npm start`.
5. **Environment Variables**:
   - `NODE_ENV`: `production`
   - `FIREBASE_SERVICE_ACCOUNT_KEY`: **Required.** The JSON key as a string.
   - `SECRETS_KEY`: Long random string that encrypts bot passwords at rest.
   - `ADMIN_EMAIL`: The primary admin (must be a verified address).
   - `DEFAULT_BOT_LIMIT`: (Optional) e.g., `3`
   - `DEFAULT_FEATURE_LIMIT`: (Optional) e.g., `5`

---

## 3. Railway Deployment
Railway is ideal for persistent workers and doesn't sleep on paid plans.

### Steps:
1. **New Project**: Deploy from GitHub repo.
2. **Variables**: Add the same variables as Render.
3. **Port**: Railway automatically detects the `PORT` variable.
4. **Health Check**: Set to `/health`.

---

## Environment Variables Reference

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | The port the server listens on | `3000` |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Full JSON service account key for Admin SDK (required in production) | *None* |
| `SECRETS_KEY` | Encrypts stored bot passwords / secret feature settings (AES-256-GCM) | *Derived from the service account* |
| `ADMIN_EMAIL` | Primary administrator (verified email, cannot be demoted) | `wingxmc26@gmail.com` |
| `MAX_TOTAL_BOTS` | Platform-wide cap on simultaneously running bots | `200` |
| `ALLOW_PRIVATE_HOSTS` | Let bots connect to LAN/loopback addresses (dev only) | `false` |
| `CORS_ORIGIN` | Extra origins allowed to open the real-time socket | *same-origin only* |
| `AUTH_CACHE_DIR` | Persistent dir for Microsoft sign-in token cache | `./.auth-cache` |
| `VITE_FIREBASE_PROJECT_ID` | Your Firebase Project ID | *From config* |
| `DEFAULT_BOT_LIMIT` | Max bots per user | `3` |
| `DEFAULT_FEATURE_LIMIT` | Max features per user | `5` |
| `ADMIN_EMAIL` | Primary administrator (must be a verified email) | `wingxmc26@gmail.com` |
| `ADMIN_EMAILS` | Extra administrators, comma separated. Verified emails only | `argongemini06@gmail.com,jakirteach323@gmail.com` |
| `SUPPORT_EMAIL` | Contact address shown in the app's support dialog | `ADMIN_EMAIL` |
| `STATS_HEARTBEAT_SEC` | How often uptime stats of running bots are saved | `600` |

---

## "One-Click" Note
The application includes a `bootstrap` logic that auto-seeds default features, migrates any legacy plaintext bot passwords into encrypted storage, and auto-recovers bots that were online before a restart (suspended users are skipped).

Without a Service Account key the server cannot start in production mode: every API call needs it to verify logins.

## Operations notes
- **Microsoft (premium) bots** sign in with a device code shown in the bot's control panel; the token is cached in `AUTH_CACHE_DIR`. Mount a persistent volume there, or bots must re-authorise after each deploy.
- **Features** run in isolated worker threads (one per feature per bot). Budget roughly 15-30 MB RAM per running feature.
- **Admin console -> User Management**: search/filter users, create accounts, edit role/limits, suspend with a reason, sign users out everywhere, send password-reset links, mark emails verified, stop a user's bots, bulk actions, CSV export and deletion (removes the user's bots, features and secrets).
- Install with `npm install` (tsx is a runtime dependency, so `NODE_ENV=production` installs work). Run tests with `npm test`.

## Dashboard and platform features
- **Redesigned dashboard**: sidebar shell, fleet summary with 24h availability ribbon, search/filter/sort, list or grid view, activity feed, setup checklist, command palette (Ctrl/Cmd+K) and a per-bot drawer (Overview, Settings, Schedule, Alerts).
- **Schedules**: weekly run windows per bot (overnight windows and time zones supported). The scheduler starts/stops bots at window edges; a manual stop inside a window is respected until the next window. Bots outside their window are not auto-recovered on boot.
- **Discord alerts**: per-bot webhook (fixed Discord host allow-list, stored encrypted, never returned to the browser). Events: online, offline, kicked, error. Messages are throttled and cannot ping anyone.
- **Availability stats**: stored in the `botStats` collection (14 days of sessions, kicks, errors, reconnects). Server-only, see `firestore.rules`.
- **Support requests**: users ask for more bot/feature slots or help; admins approve (optionally with a different value) or decline in Admin, Support. Stored in `supportRequests` (server-only). Contact address: `SUPPORT_EMAIL`.
- **Maintenance mode and announcement banner**: set in Admin, Platform. Maintenance blocks starting and restarting bots (running bots are not touched).

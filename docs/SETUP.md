# MineNode – setup, deployment and testing

> **Status:** the code was written without network access, so `npm install`, `npm run typecheck`
> and `npm run build` have **not been run**. Run them first (step 1 below) and fix anything they report.
> Nothing in this repo has been tested against a live Firebase project or Minecraft server.

## 1. Local setup
```bash
nvm use            # Node 20
npm install        # creates package-lock.json – commit it
cp .env.example .env
npm run typecheck
npm run build
npm run dev        # API on :3000, Vite on :5173
```

## 2. Firebase (project `minenode-new`)
1. Console → **Authentication → Sign-in method** → enable **Email/Password**.
2. Console → **Firestore Database** → create (production mode).
3. Console → **Project settings → General → Your apps → Web app** → copy the **Web API Key** into
   `VITE_FIREBASE_API_KEY`. (It is not included anywhere in this repo – never invent it.)
4. Console → **Project settings → Service accounts → Generate new private key**. From the JSON take
   `client_email` → `FIREBASE_CLIENT_EMAIL` and `private_key` → `FIREBASE_PRIVATE_KEY`
   (keep the `\n` sequences; the server converts them to real newlines). Never commit this file.
5. Authentication → Settings → **Authorized domains**: add your Railway domain.
6. Deploy rules and indexes:
```bash
npm i -g firebase-tools && firebase login
firebase use minenode-new
firebase deploy --only firestore:rules,firestore:indexes,storage
```
Rules: clients may only **read** their own documents; all writes go through the backend (Admin SDK), so
roles, plans and limits cannot be changed from the browser. Do not use `allow read, write: if true` – even
for testing – because anyone with your public project ID could read or erase the database.
The `botLogs` index must finish building (Console → Firestore → Indexes) before saved logs load.

## 3. Railway
1. New project → **Deploy from GitHub repo**. Node 20 is pinned via `.nvmrc` and `engines`.
2. Variables (service → Variables). `VITE_*` values are baked in at build time, so set them before deploying:
   `NODE_ENV=production`, `CLIENT_ORIGIN=https://<your-app>.up.railway.app`, `FIREBASE_PROJECT_ID`,
   `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `BOOTSTRAP_ADMIN_EMAILS`, and every `VITE_FIREBASE_*`
   from `.env.example`. Do **not** set `PORT` – Railway provides it.
3. `railway.json` builds with `npm install --include=dev && npm run build` (devDependencies such as
   TypeScript/Vite are needed to build) and starts with `npm start`. Health check: `GET /api/health`.
4. Bots are long-lived processes: keep **one replica** (sessions live in server memory; desired state is in Firestore
   and bots resume on restart).

## 4. First admin
Set `BOOTSTRAP_ADMIN_EMAILS=you@example.com`, register with that address and **verify the email**
(the link Firebase sends). On the first authenticated request the account becomes `superadmin` – only while no
superadmin exists yet. Afterwards manage roles in **Admin → Users**. Role changes sign the target out; admin
claims are re-checked on the server for every request.

## 5. Testing checklist (manual – none of this has been executed yet)
- Register → verify email → log out → log in on another browser: same bots/settings appear.
- Create a bot pointing at a server you own (offline-mode test server is easiest) → Start → status, uptime,
  ping, health, console and chat update live; send chat; Stop/Restart; delete.
- Kick the bot (or stop the server): status goes `reconnecting`, delay follows your settings, history shows attempts.
- Marketplace: install on a bot, edit config, disable, uninstall; submit a custom feature → approve it as admin.
- Admin: suspend a user (their bots stop and they are signed out), ban/unban, change plan, post an announcement,
  reply to a ticket, toggle maintenance mode (non-staff see the maintenance page).
- Security: `curl /api/admin/overview` with a normal user's token → 403; without a token → 401.
- Mobile: open on a phone width – drawer menu, FAB on the bots page, tables scroll horizontally.

## 6. Known limits
- Payments: no provider is connected. `/api/billing/checkout` returns 501 and never changes a plan.
- Marketplace features are declarative (chat responder, scheduled message, join greeter, spawn commands) –
  no user code is executed, which is the sandbox.
- Log upload to Cloud Storage only works if a storage bucket is configured for the Admin SDK.
- Admin user list shows the 500 newest users.

# MineNode v2 migration notes

## Implemented in this update
- Removed Firebase Web SDK, Firebase Admin SDK, Firestore configuration/rules, Firebase auth pages, email login/register, Google login and password reset.
- Added a single access-code entry screen. `ACCESS_CODES` accepts comma-separated codes; each code maps to an isolated workspace.
- Added `MASTER_ADMIN_CODE` for the Master Admin workspace.
- Added server-signed sessions with active-code checks, rate-limited access attempts, and access attempt activity logging.
- Added server-side workspace persistence using a JSON store under `DATA_DIR`; mount a Railway Volume at `/data`.
- Added Master Admin workspace list, rename, enable/disable, reset, counts, and cross-workspace bot/admin views.
- Added bot configuration JSON import/export endpoints and Dashboard controls. Secret values are deliberately excluded from exports.
- Retained the existing Mineflayer engine, Microsoft Minecraft account device authentication, bot profiles, console, reconnect, schedules, feature runtime/marketplace, Discord alerts, support inbox, activity logs, platform settings, and system metrics.

## Railway setup required
Configure `ACCESS_CODES`, `MASTER_ADMIN_CODE`, `SESSION_SECRET`, `WORKSPACE_ID_SECRET`, `SECRETS_KEY`, and `DATA_DIR=/data`. Mount a persistent volume at `/data`. The three secret variables must be long random values (at least 32 characters). Keep `WORKSPACE_ID_SECRET` and `SECRETS_KEY` unchanged after creating workspaces and storing encrypted credentials.

## Data migration
This is a fresh storage/authentication model. Existing Firebase users, Firestore documents, and Firebase Storage files are not automatically migrated. The old Firebase environment variables are no longer read by this code and can be removed from Railway after deploying this version.

## Remaining feature work
The selected existing features are retained where present in the source. The following selected additions still need a dedicated implementation pass and are not represented as completed functionality in this ZIP: per-bot CPU/RAM metering, a full custom bot-template gallery, a full feature compatibility checker UI, and complete custom branding controls. Workspace storage management currently provides per-workspace bot/feature/support counts plus reset; it does not yet expose byte-accurate quota accounting.

## Validation status
TypeScript/TSX syntax transpilation completed with zero syntax diagnostics. A full `npm install`, TypeScript type-check, production build, and runtime integration test could not be completed in this environment because dependency installation timed out. Run `npm install`, `npm run lint`, `npm test`, and `npm run build` before deploying.

import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import os from 'os';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { botManager, type BotLifecycleEvent } from './server/botManager.js';
import { parseZipFeature } from './server/featureSandbox.js';
import {
  verifyAuthToken,
  requireAdmin,
  authenticateToken,
  invalidateUserCache,
  AuthenticatedUser,
} from './server/authMiddleware.js';
import { globalSettings, sanitizeSettingsPatch, publicSettingsView } from './server/settings.ts';
import { assertPublicHost } from './server/netGuard.ts';
import { rateLimit } from './server/rateLimit.ts';
import { encryptSecret, decryptSecret } from './server/secrets.ts';
import { sanitizeProfileInput } from './server/profiles.ts';
import { StatsStore, type BotStats } from './server/stats.ts';
import { BotScheduler } from './server/scheduler.ts';
import { NotifyThrottle, buildDiscordPayload, sendDiscord, shouldNotify, validateDiscordWebhookUrl } from './server/notify.ts';
import { MAX_OPEN_REQUESTS, LIMIT_FIELD, validateSupportInput, validateResolution } from './server/support.ts';
import { isInWindow } from './src/lib/schedule.ts';
import { CustomFeature, ActivityLog, BotProfile, SupportRequest, NotificationSettings } from './src/types.js';
import { db, storage, FieldValue, workspaceIdFor } from './server/localStore.js';
import { issueSession } from './server/authMiddleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
if (process.env.NODE_ENV === 'production') {
  const missing = ['ACCESS_CODES','MASTER_ADMIN_CODE','SESSION_SECRET','WORKSPACE_ID_SECRET','SECRETS_KEY'].filter((k)=>!(process.env[k]||'').trim());
  if (missing.length) throw new Error(`Missing required Railway Variables: ${missing.join(', ')}`);
  if ((process.env.SESSION_SECRET || '').length < 32 || (process.env.WORKSPACE_ID_SECRET || '').length < 32 || (process.env.SECRETS_KEY || '').length < 32) throw new Error('SESSION_SECRET, WORKSPACE_ID_SECRET and SECRETS_KEY must each contain at least 32 characters.');
}
const MAX_PROFILES_PER_USER = Number(process.env.MAX_PROFILES_PER_USER) || 25;
const AUTH_CACHE_DIR = process.env.AUTH_CACHE_DIR || path.resolve(process.cwd(), '.auth-cache');
const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
// Same-origin only unless CORS_ORIGIN is configured.
const io = new SocketIOServer(server, allowedOrigins.length ? { cors: { origin: allowedOrigins } } : {});

// Guard against asynchronous network errors (e.g. getaddrinfo ENOTFOUND) from crashing the server
process.on('uncaughtException', (err: any) => {
  console.warn('[Server Guard] Caught unhandled process exception:', err?.message || err);
});
process.on('unhandledRejection', (reason: any) => {
  console.warn('[Server Guard] Caught unhandled promise rejection:', reason?.message || reason);
});

botManager.setSocketIO(io);

// ----------------------------------------------------------------------------
// State
// ----------------------------------------------------------------------------
const featuresStore = new Map<string, CustomFeature>();
let activityLogs: ActivityLog[] = [];
/** Bot online/offline/kick events for the per-user activity feed. Kept in memory only (they are frequent). */
const eventFeed: ActivityLog[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();
/** Express 4 does not catch rejected promises: wrap every async handler. */
const ah = (fn: (req: Request, res: Response, next: NextFunction) => any) =>
  (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req, res, next)).catch(next);

// ----------------------------------------------------------------------------
// Default (system) features. Bump `version` whenever the code changes so the
// stored copy in local store is refreshed on boot.
// ----------------------------------------------------------------------------
const stamp = nowIso();
const defaultFeatures: CustomFeature[] = [
  {
    id: 'feat-auto-greet',
    userId: 'system',
    authorEmail: 'system@minenode.internal',
    name: 'Auto-Greeter',
    description: 'Greets players when they join the Minecraft server and responds politely.',
    version: '1.1.0',
    entryPoint: 'index.js',
    botApiVersion: '1.0',
    permissions: ['chat', 'events'],
    configSchema: JSON.stringify({
      greetingMessage: { type: 'string', label: 'Greeting Text', default: 'Welcome to the server,' },
    }),
    code: `
      api.log("Auto-Greeter initialized with message: " + (api.config.greetingMessage || "Welcome!"));
      api.events.on('playerJoined', function(player) {
        api.chat.send((api.config.greetingMessage || "Welcome to the server,") + " " + player.username);
      });
    `,
    isPublic: true,
    status: 'approved',
    createdAt: stamp,
    updatedAt: stamp,
  },
  {
    id: 'feat-status-reporter',
    userId: 'system',
    authorEmail: 'system@minenode.internal',
    name: 'Status Broadcast',
    description: 'Answers player !status chat queries with coordinates and current dimension.',
    version: '1.1.0',
    entryPoint: 'index.js',
    botApiVersion: '1.0',
    permissions: ['chat', 'status'],
    code: `
      api.chat.onMessage(function(sender, msg) {
        if (msg.trim() === '!status') {
          var st = api.status.get();
          if (st && st.position) {
            api.chat.send("Coordinates: " + st.position.x + ", " + st.position.y + ", " + st.position.z + " | Health: " + st.health + "/20 | Dimension: " + st.dimension);
          }
        }
      });
    `,
    isPublic: true,
    status: 'approved',
    createdAt: stamp,
    updatedAt: stamp,
  },
  {
    id: 'feat-auto-login',
    userId: 'system',
    authorEmail: 'system@minenode.internal',
    name: 'Auto-Login System (AuthMe / nLogin)',
    description: 'Detects server authentication prompts (/login, /register) after the bot joins and answers them. The password is stored encrypted and never shown again.',
    version: '1.1.0',
    entryPoint: 'index.js',
    botApiVersion: '1.0',
    permissions: ['chat', 'events'],
    configSchema: JSON.stringify({
      password: { type: 'string', label: 'Server Password', default: '', secret: true },
      commandFormat: { type: 'string', label: 'Command Format (auto, /login or /register)', default: 'auto' },
    }),
    code: `
      api.log("Auto-Login feature loaded. Ready to authenticate upon server join.");
      var pass = api.config.password || "";
      var fmt = api.config.commandFormat || "auto";
      var lastSent = 0;

      function respond(kind) {
        var now = Date.now();
        if (now - lastSent < 3000) return; // avoid spamming
        lastSent = now;
        if (kind === 'register') api.chat.send("/register " + pass + " " + pass);
        else api.chat.send("/login " + pass);
      }

      // Server prompts arrive as system messages (not player chat).
      api.chat.onServerMessage(function(msg) {
        if (!pass) return;
        var lower = String(msg).toLowerCase();
        if (lower.indexOf('/register') !== -1 && fmt !== '/login') {
          api.log("[Auto-Login] Responding to /register prompt");
          respond('register');
        } else if (lower.indexOf('/login') !== -1 && fmt !== '/register') {
          api.log("[Auto-Login] Responding to /login prompt");
          respond('login');
        }
      });
    `,
    isPublic: true,
    status: 'approved',
    createdAt: stamp,
    updatedAt: stamp,
  },
];

// ----------------------------------------------------------------------------
// Persistence helpers
// ----------------------------------------------------------------------------
async function loadSettings() {
  try {
    const snap = await db.collection('systemSettings').doc('global').get();
    if (snap.exists) {
      // Only known keys with the right type are accepted from storage.
      const data = snap.data() || {};
      for (const key of Object.keys(globalSettings) as Array<keyof typeof globalSettings>) {
        if (data[key] !== undefined && typeof data[key] === typeof globalSettings[key]) (globalSettings as any)[key] = data[key];
      }
    }
  } catch (e: any) {
    console.warn('[Settings] Using defaults:', e.message);
  }
}

async function saveSettings() {
  try {
    await db.collection('systemSettings').doc('global').set({ ...globalSettings, updatedAt: nowIso() });
  } catch (e: any) {
    console.warn('[Settings] Could not persist settings:', e.message);
  }
}

async function initializeFeatures() {
  try {
    const featCol = db.collection('features');
    const snapshot = await featCol.get();
    snapshot.forEach((doc: any) => {
      const feat = doc.data() as CustomFeature;
      featuresStore.set(feat.id, { ...feat, id: feat.id || doc.id });
    });
    // Seed / refresh the built-in features.
    for (const f of defaultFeatures) {
      const stored = featuresStore.get(f.id);
      if (!stored || (stored.userId === 'system' && stored.version !== f.version)) {
        const next = stored ? { ...f, createdAt: stored.createdAt, status: stored.status, isPublic: stored.isPublic } : f;
        await featCol.doc(f.id).set(next);
        featuresStore.set(f.id, next);
      }
    }
    console.log(`Loaded ${featuresStore.size} features from local store.`);
  } catch (error: any) {
    console.warn('[Features] Could not load features from local store, using defaults only:', error.message);
    for (const f of defaultFeatures) if (!featuresStore.has(f.id)) featuresStore.set(f.id, f);
  }
}

async function loadActivityLogs() {
  try {
    const snap = await db.collection('activityLogs').orderBy('timestamp', 'desc').limit(500).get();
    activityLogs = snap.docs.map((d: any) => d.data() as ActivityLog);
  } catch (e: any) {
    console.warn('[Logs] Could not load persisted activity logs:', e.message);
  }
  if (activityLogs.length === 0) {
    activityLogs = [{
      id: 'log-boot',
      userId: 'system',
      userEmail: 'system@minenode.internal',
      action: 'Platform Bootstrapped',
      category: 'security',
      details: 'MineNode Minecraft Java Bot engine and worker daemon initialized.',
      timestamp: nowIso(),
    }];
  }
}

async function recordActivity(
  userId: string,
  userEmail: string,
  action: string,
  category: ActivityLog['category'],
  details: string,
  extra: { profileId?: string; level?: ActivityLog['level'] } = {}
) {
  const logId = `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const log: ActivityLog = { id: logId, userId, userEmail, action, category, details: String(details).slice(0, 1000), timestamp: nowIso(), ...extra };
  activityLogs.unshift(log);
  if (activityLogs.length > 500) activityLogs.pop();
  try {
    await db.collection('activityLogs').doc(logId).set(log);
  } catch (e) {
    console.error('[Persistence] Failed to sync activity log:', (e as any)?.message);
  }
}

// --- bot profiles (public doc) + secrets (server-only doc) -------------------
const ownerCache = new Map<string, { userId: string | null; exp: number }>();

async function getProfileDoc(id: string): Promise<BotProfile | null> {
  const snap = await db.collection('botProfiles').doc(id).get();
  return snap.exists ? ({ ...(snap.data() as BotProfile), id }) : null;
}

async function getProfileOwner(id: string): Promise<string | null> {
  const live = botManager.getSession(id)?.profile.userId;
  if (live) return live;
  const hit = ownerCache.get(id);
  if (hit && hit.exp > Date.now()) return hit.userId;
  const doc = await getProfileDoc(id);
  ownerCache.set(id, { userId: doc?.userId ?? null, exp: Date.now() + 30_000 });
  return doc?.userId ?? null;
}

interface SecretDoc {
  userId: string;
  loginPassword?: string;
  /** Encrypted Discord webhook URL. */
  discordWebhook?: string;
  featureSecrets?: Record<string, Record<string, string>>;
}

async function getSecretDoc(id: string): Promise<SecretDoc | null> {
  const snap = await db.collection('botSecrets').doc(id).get();
  return snap.exists ? (snap.data() as SecretDoc) : null;
}

/** Profile + decrypted secrets, used only to run a bot. Never sent to clients. */
async function loadRuntimeProfile(id: string): Promise<BotProfile | null> {
  const profile = await getProfileDoc(id);
  if (!profile) return null;
  const secrets = await getSecretDoc(id);
  const runtime: BotProfile = { ...profile, featureConfigs: JSON.parse(JSON.stringify(profile.featureConfigs || {})) };
  if (secrets?.loginPassword) {
    try { runtime.loginPassword = decryptSecret(secrets.loginPassword); } catch { console.warn(`[Secrets] Cannot decrypt login password for ${id}`); }
  }
  for (const [fid, kv] of Object.entries(secrets?.featureSecrets || {})) {
    runtime.featureConfigs![fid] ||= {};
    for (const [k, enc] of Object.entries(kv)) {
      try { runtime.featureConfigs![fid][k] = decryptSecret(enc); } catch { /* skip */ }
    }
  }
  return runtime;
}

function featuresFor(userId: string): CustomFeature[] {
  const list: CustomFeature[] = [];
  for (const f of featuresStore.values()) {
    if (f.userId === userId || (f.isPublic && f.status === 'approved')) list.push(f);
  }
  return list;
}

async function setProfileStatus(profileId: string, status: 'running' | 'stopped') {
  try {
    const patch: Record<string, any> = { status, updatedAt: nowIso() };
    if (status === 'running') patch.lastHeartbeat = nowIso();
    await db.collection('botProfiles').doc(profileId).update(patch);
  } catch (e: any) {
    console.warn('[Persistence] Failed to update bot status in local store:', e.message);
  }
}

botManager.setResolver({
  profile: (id) => loadRuntimeProfile(id),
  features: (userId) => featuresFor(userId),
});
botManager.onStopped((profileId, reason, fatal) => {
  void setProfileStatus(profileId, 'stopped');
  if (fatal) {
    void (async () => {
      const owner = await getProfileOwner(profileId).catch(() => null);
      recordActivity(owner || 'system', 'system@minenode.internal', 'Bot Stopped', 'bot', `Profile ${profileId}: ${reason}`, { profileId, level: 'error' });
    })();
  }
});
botManager.setLogUploader(async ({ userId, profileId, logs }) => {
  try {
    const bucket = storage.bucket();
    const file = bucket.file(`logs/${userId}/${profileId}/${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await file.save(JSON.stringify(logs, null, 2), { metadata: { contentType: 'application/json' }, resumable: false });
    return `gs://${bucket.name}/${file.name}`;
  } catch {
    return null;
  }
});

// ----------------------------------------------------------------------------
// Availability stats, activity feed and Discord alerts (all driven by bot lifecycle events)
// ----------------------------------------------------------------------------
const stats = new StatsStore(
  {
    async load(ids) {
      const out = new Map<string, BotStats>();
      if (!ids.length) return out;
      const snaps = await db.getAll(...ids.map((id) => db.collection('botStats').doc(id)));
      for (const s of snaps) if (s.exists) out.set(s.id, s.data() as BotStats);
      return out;
    },
    async save(st) {
      await db.collection('botStats').doc(st.profileId).set(st);
    },
  },
  { heartbeatMs: (Number(process.env.STATS_HEARTBEAT_SEC) || 600) * 1000 }
);

const notifyThrottle = new NotifyThrottle();
const alertCache = new Map<string, { value: { profile: BotProfile; url?: string } | null; exp: number }>();
const lastAnnounced = new Map<string, string>();

/** Profile + decrypted Discord webhook, cached briefly (alerts are rare, but a flapping bot is not). */
async function loadAlertTarget(profileId: string) {
  const hit = alertCache.get(profileId);
  if (hit && hit.exp > Date.now()) return hit.value;
  const profile = await getProfileDoc(profileId);
  let value: { profile: BotProfile; url?: string } | null = null;
  if (profile) {
    let url: string | undefined;
    if (profile.notifications?.discordEnabled && profile.hasDiscordWebhook) {
      const secrets = await getSecretDoc(profileId);
      if (secrets?.discordWebhook) {
        try { url = decryptSecret(secrets.discordWebhook); } catch { console.warn(`[Alerts] Cannot decrypt webhook for ${profileId}`); }
      }
    }
    value = { profile, url };
  }
  alertCache.set(profileId, { value, exp: Date.now() + 30_000 });
  return value;
}

/** True the first time an event kind happens since the bot was last online (so an outage is announced once). */
function firstOfKind(e: BotLifecycleEvent): boolean {
  if (e.type === 'online') { lastAnnounced.set(e.profileId, 'online'); return true; }
  if (lastAnnounced.get(e.profileId) === e.type) return false;
  lastAnnounced.set(e.profileId, e.type);
  return true;
}

const FEED_META: Record<BotLifecycleEvent['type'], { action: string; level: NonNullable<ActivityLog['level']> }> = {
  online: { action: 'Bot online', level: 'success' },
  offline: { action: 'Bot offline', level: 'info' },
  kicked: { action: 'Bot kicked', level: 'warning' },
  error: { action: 'Connection problem', level: 'error' },
};

function pushFeed(e: BotLifecycleEvent) {
  const meta = FEED_META[e.type];
  eventFeed.unshift({
    id: `ev-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    userId: e.userId,
    userEmail: 'system@minenode.internal',
    action: e.reconnect ? 'Bot reconnected' : meta.action,
    category: 'bot',
    details: e.detail ? `${e.name}: ${e.detail}`.slice(0, 300) : e.name,
    timestamp: nowIso(),
    profileId: e.profileId,
    level: meta.level,
  });
  if (eventFeed.length > 1000) eventFeed.length = 1000;
}

async function dispatchAlert(e: BotLifecycleEvent) {
  try {
    const target = await loadAlertTarget(e.profileId);
    if (!target || !shouldNotify(target.profile.notifications, !!target.url, e.type)) return;
    if (!notifyThrottle.allow(e.profileId, e.type)) return;
    const detail = e.type === 'online' && e.reconnect ? 'The connection was restored.' : e.detail;
    const result = await sendDiscord(target.url!, buildDiscordPayload(e.type, { botName: e.name, host: e.host, port: e.port, detail }));
    if (!result.ok) {
      recordActivity(e.userId, 'system@minenode.internal', 'Discord alert failed', 'bot', `${e.name}: ${result.error}`, { profileId: e.profileId, level: 'warning' });
    }
  } catch (err: any) {
    console.warn('[Alerts] Dispatch failed:', err?.message);
  }
}

botManager.onLifecycle((e) => {
  if (e.type === 'online') void stats.onOnline(e.profileId, e.userId, { reconnect: e.reconnect });
  else void stats.onOffline(e.profileId, e.userId, e.type);

  if (e.manual) { lastAnnounced.delete(e.profileId); return; } // stopped on purpose: nothing to announce
  if (!firstOfKind(e)) return;
  pushFeed(e);
  void dispatchAlert(e);
});

// ---- scheduler: starts/stops bots at their weekly window boundaries
const scheduler = new BotScheduler({
  async start(p) {
    const r = await launchBot(null, p.id, 'start', { source: 'schedule' });
    return r.status === 200 ? { ok: true } : { ok: false, error: String(r.body.error || 'Unknown error') };
  },
  stop(p) {
    botManager.stopBot(p.id, 'Schedule window ended', { silent: true });
    void setProfileStatus(p.id, 'stopped');
  },
  isActive(id) {
    const s = botManager.getSession(id);
    return !!s && ['online', 'connecting', 'reconnecting'].includes(s.status);
  },
  note(p, action, details, level) {
    recordActivity(p.userId, 'system@minenode.internal', action, 'bot', details, { profileId: p.id, level });
  },
});

function trackSchedule(profileId: string, doc: Partial<BotProfile> | null) {
  if (doc?.schedule?.enabled) scheduler.set({ id: profileId, userId: doc.userId!, name: doc.name || profileId, schedule: doc.schedule }, profileId);
  else scheduler.remove(profileId);
}

async function loadSchedules() {
  try {
    const snap = await db.collection('botProfiles').where('schedule.enabled', '==', true).get();
    snap.forEach((d: any) => trackSchedule(d.id, d.data() as BotProfile));
    console.log(`[Scheduler] Tracking ${scheduler.size()} scheduled bot(s).`);
  } catch (e: any) {
    console.warn('[Scheduler] Could not load schedules:', e.message);
  }
}

/** Removes a feature everywhere: memory, local store, Storage, running bots and profiles that use it. */
async function deleteFeatureEverywhere(feat: CustomFeature) {
  featuresStore.delete(feat.id);
  botManager.unloadFeatureEverywhere(feat.id);
  try { await db.collection('features').doc(feat.id).delete(); } catch (e: any) { console.warn('[Features] local store delete failed:', e.message); }
  if (feat.storagePath) {
    try { await storage.bucket().file(feat.storagePath).delete({ ignoreNotFound: true }); } catch { /* best effort */ }
  }
  try {
    const users = await db.collection('botProfiles').where('activeFeatures', 'array-contains', feat.id).get();
    for (const d of users.docs) {
      const cfg = { ...(d.data().featureConfigs || {}) };
      delete cfg[feat.id];
      await d.ref.update({ activeFeatures: (d.data().activeFeatures || []).filter((x: string) => x !== feat.id), featureConfigs: cfg });
    }
  } catch { /* best effort */ }
}

async function persistFeature(feat: CustomFeature) {
  feat.updatedAt = nowIso();
  try { await db.collection('features').doc(feat.id).set(feat); } catch (e: any) { console.error('[Persistence] Failed to sync feature:', e.message); }
}

async function deleteProfileEverywhere(profileId: string) {
  botManager.stopBot(profileId, 'Profile deleted', { silent: true });
  await db.collection('botProfiles').doc(profileId).delete();
  try { await db.collection('botSecrets').doc(profileId).delete(); } catch { /* ignore */ }
  try { await stats.flush(); await db.collection('botStats').doc(profileId).delete(); } catch { /* ignore */ }
  stats.forget(profileId);
  scheduler.remove(profileId);
  alertCache.delete(profileId);
  lastAnnounced.delete(profileId);
  notifyThrottle.forget(profileId);
  ownerCache.delete(profileId);
  const safeId = String(profileId).replace(/[^a-zA-Z0-9_-]/g, '_');
  try { fs.rmSync(path.join(AUTH_CACHE_DIR, safeId), { recursive: true, force: true }); } catch { /* ignore */ }
}

// ----------------------------------------------------------------------------
// Launching bots (shared by /start, /restart and boot recovery)
// ----------------------------------------------------------------------------
async function ownerLimit(userId: string): Promise<number> {
  try {
    const snap = await db.collection('users').doc(userId).get();
    const v = snap.exists ? snap.data()?.botLimit : undefined;
    return Number.isFinite(v) ? v : globalSettings.defaultBotLimit;
  } catch {
    return globalSettings.defaultBotLimit;
  }
}

async function launchBot(
  actor: AuthenticatedUser | null,
  profileId: string,
  mode: 'start' | 'restart',
  opts: { source?: 'user' | 'recovery' | 'schedule' } = {}
): Promise<{ status: number; body: Record<string, any> }> {
  const source = opts.source ?? (actor ? 'user' : 'recovery');
  const profile = await loadRuntimeProfile(profileId);
  if (!profile) return { status: 404, body: { error: 'Bot profile not found. Save the profile first.' } };
  if (actor && profile.userId !== actor.uid && actor.role !== 'admin') {
    return { status: 403, body: { error: 'You are not authorized to run this bot.' } };
  }

  // Maintenance blocks new starts (not recovery of bots that were already running, and not administrators).
  if (globalSettings.maintenanceMode && source !== 'recovery' && actor?.role !== 'admin') {
    return { status: 503, body: { error: globalSettings.maintenanceMessage || 'MineNode is in maintenance. Starting bots is temporarily disabled.', maintenance: true } };
  }
  if (source === 'schedule') {
    try {
      const owner = await db.collection('users').doc(profile.userId).get();
      if (owner.exists && owner.data()?.isSuspended) return { status: 403, body: { error: 'The owner of this bot is suspended.' } };
    } catch { /* fall through; limits below still apply */ }
  }

  const existing = botManager.getSession(profileId);
  const isActive = !!existing && ['online', 'connecting', 'reconnecting'].includes(existing.status);

  if (mode === 'start' && isActive && existing!.status !== 'reconnecting') {
    return { status: 400, body: { error: 'Bot connection already active or in progress for this profile.' } };
  }

  const isAdminActor = actor?.role === 'admin';
  if (!isActive && !isAdminActor) {
    const max = await ownerLimit(profile.userId);
    if (botManager.getUserActiveCount(profile.userId) >= max) {
      return { status: 400, body: { error: `Bot limit exceeded. Your account is permitted a maximum of ${max} active bots. Stop an existing bot or ask an administrator for a higher limit.` } };
    }
  }
  if (!isActive && botManager.getActiveCount() >= globalSettings.maxTotalBots) {
    return { status: 503, body: { error: 'The platform is at capacity. Please try again later.' } };
  }

  const host = await assertPublicHost(profile.serverHost);
  if (!host.ok) return { status: 400, body: { error: host.error } };

  const result = mode === 'restart'
    ? await botManager.restartBot(profile)
    : await botManager.startBot(profile);
  if (!result.success) return { status: 400, body: { error: result.message } };

  await setProfileStatus(profileId, 'running');
  return { status: 200, body: { success: true, message: result.message } };
}

async function recoverBots() {
  console.log('[Recovery] Scanning for active bot profiles...');
  try {
    const snapshot = await db.collection('botProfiles').where('status', '==', 'running').get();
    if (snapshot.empty) return console.log('[Recovery] No active bots to recover.');
    let recovered = 0;
    for (const doc of snapshot.docs) {
      const p = doc.data() as BotProfile;
      try {
        const u = await db.collection('users').doc(p.userId).get();
        if (u.exists && u.data()?.isSuspended) {
          await setProfileStatus(doc.id, 'stopped');
          continue;
        }
        // Scheduled bots only run inside their windows; the scheduler starts them when the next one opens.
        if (p.schedule?.enabled && !isInWindow(p.schedule, new Date())) {
          await setProfileStatus(doc.id, 'stopped');
          continue;
        }
        console.log(`[Recovery] Restarting bot: ${p.name} (${p.botUsername})`);
        const r = await launchBot(null, doc.id, 'start', { source: 'recovery' });
        if (r.status === 200) recovered++;
        else await setProfileStatus(doc.id, 'stopped');
      } catch (e: any) {
        console.warn(`[Recovery] ${doc.id} failed:`, e.message);
      }
      await sleep(750); // stagger logins to avoid connection-throttle kicks
    }
    console.log(`[Recovery] Recovered ${recovered} bot sessions.`);
  } catch (error: any) {
    console.error('[Recovery] Failed to recover bots:', error.message);
  }
}

/**
 * One-time migration: older versions stored `loginPassword` (and feature configs) in plaintext inside
 * botProfiles. Move login passwords into the encrypted, server-only botSecrets collection.
 */
async function migrateLegacySecrets() {
  try {
    const snap = await db.collection('botProfiles').get();
    let moved = 0;
    for (const d of snap.docs) {
      const data = d.data() as Record<string, any>;
      if (typeof data.loginPassword !== 'string') continue;
      if (data.loginPassword.trim()) {
        const existing: SecretDoc = (await getSecretDoc(d.id)) || { userId: data.userId };
        if (!existing.loginPassword) existing.loginPassword = encryptSecret(data.loginPassword.trim());
        await db.collection('botSecrets').doc(d.id).set(existing);
        await d.ref.update({ loginPassword: FieldValue.delete(), hasLoginPassword: true });
      } else {
        await d.ref.update({ loginPassword: FieldValue.delete() });
      }
      moved++;
    }
    if (moved) console.log(`[Migration] Moved ${moved} plaintext bot password(s) into encrypted storage.`);
  } catch (e: any) {
    console.warn('[Migration] Legacy secret migration skipped:', e.message);
  }
}

async function bootstrap() {
  await loadSettings();
  await migrateLegacySecrets();
  await Promise.all([initializeFeatures(), loadActivityLogs()]);
  stats.start();
  await recoverBots();
  await loadSchedules();
  scheduler.start();
  void scheduler.tick(); // catch up right away: scheduled bots inside their window start now
}
const bootstrapped = bootstrap().catch(console.error);

// ----------------------------------------------------------------------------
// Middleware
// ----------------------------------------------------------------------------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

const apiLimiter = rateLimit({ windowMs: 60_000, max: 900 });
const chatLimiter = rateLimit({ windowMs: 10_000, max: 15, message: 'You are sending chat messages too quickly.' });
const moveLimiter = rateLimit({ windowMs: 10_000, max: 150 });
const startLimiter = rateLimit({ windowMs: 60_000, max: 20, message: 'Too many start/stop requests. Please wait a moment.' });
const uploadLimiter = rateLimit({ windowMs: 3_600_000, max: 20, message: 'Upload limit reached. Try again later.' });
const accessLimiter = rateLimit({ windowMs: 15 * 60_000, max: 12, message: 'Too many access attempts. Try again later.' });
app.use('/api', apiLimiter);

// ----------------------------------------------------------------------------
// Health
// ----------------------------------------------------------------------------
app.get(['/health', '/api/health'], (_req, res) => {
  res.json({ status: 'ok', timestamp: nowIso(), uptime: Math.floor(process.uptime()) });
});

app.get('/api/system/metrics', verifyAuthToken, requireAdmin, (_req, res) => {
  const totalMem = os.totalmem();
  const usedMem = totalMem - os.freemem();
  const cores = Math.max(1, os.cpus().length);
  res.json({
    cpuUsagePercent: Math.min(100, Math.round((os.loadavg()[0] / cores) * 100)),
    ramUsageMb: Math.round(usedMem / (1024 * 1024)),
    totalRamMb: Math.round(totalMem / (1024 * 1024)),
    activeBots: botManager.getActiveCount(),
    workerUptime: Math.floor(process.uptime()),
    status: 'healthy',
    nodeVersion: process.version,
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
  });
});

// ----------------------------------------------------------------------------
// Auth / profile sync
// ----------------------------------------------------------------------------
app.post('/api/access/login', accessLimiter, ah(async (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code || code.length > 256) return res.status(400).json({ error: 'Enter a valid access code.' });
  const master = (process.env.MASTER_ADMIN_CODE || '').trim();
  const codes = (process.env.ACCESS_CODES || '').split(',').map((v:string)=>v.trim()).filter(Boolean);
  const same = (a:string,b:string) => { const x=Buffer.from(a), y=Buffer.from(b); return x.length===y.length && crypto.timingSafeEqual(x,y); };
  const isMaster = !!master && same(code, master);
  const validCode = codes.find((v:string)=>same(code,v));
  if (!isMaster && !validCode) { recordActivity('security-attempts','Access Gate','Rejected Access Code','security',`Rejected access attempt from ${String(req.ip||'unknown').slice(0,80)}`).catch(()=>{}); return res.status(401).json({ error: 'Invalid or disabled access code.' }); }
  const workspaceId = isMaster ? 'master' : workspaceIdFor(validCode!);
  const uid = isMaster ? 'master-admin' : workspaceId;
  const ref = db.collection('workspaces').doc(workspaceId);
  const snap = await ref.get();
  const old = snap.exists ? snap.data() : {};
  if (old?.active === false) return res.status(403).json({ error: 'This workspace has been disabled by the administrator.' });
  const account = { uid, email: isMaster ? 'master@minenode.local' : '', displayName: isMaster ? 'Master Admin' : (old?.name || 'Workspace'), workspaceName: isMaster ? 'Master Admin' : (old?.name || 'Workspace'), role: isMaster ? 'admin' : 'user', isPrimaryAdmin: isMaster, workspaceId, accessCodeId: isMaster ? workspaceIdFor(master) : workspaceId, botLimit: 999, featureLimit: 999 };
  await ref.set({ ...old, id:workspaceId, name:account.workspaceName, isMaster, active:true, lastAccessAt:nowIso(), createdAt:old?.createdAt||nowIso() });
  const token = issueSession({ ...account, emailVerified:true } as AuthenticatedUser);
  recordActivity(uid, account.email, 'Workspace Access','security',`${isMaster?'Master admin':'Workspace'} accessed MineNode`).catch(()=>{});
  res.json({ token, account });
}));
app.get('/api/access/me', verifyAuthToken, (req,res)=>res.json({ ...req.user, displayName:req.user!.workspaceName }));

app.get('/api/settings/public', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(publicSettingsView());
});

// ----------------------------------------------------------------------------
// Bot profiles (CRUD is server-side so secrets can be encrypted and input validated)
// ----------------------------------------------------------------------------
app.get('/api/profiles', verifyAuthToken, ah(async (req, res) => {
  const snap = await db.collection('botProfiles').where('userId', '==', req.user!.uid).get();
  res.json(snap.docs.map((d: any) => ({ ...d.data(), id: d.id })));
}));

app.get('/api/profiles/export', verifyAuthToken, ah(async (req,res)=>{ const snap=await db.collection('botProfiles').where('userId','==',req.user!.uid).get(); const profiles=snap.docs.map((d:any)=>{const v=d.data(); return {...v,id:d.id,hasLoginPassword:!!v.hasLoginPassword,hasDiscordWebhook:!!v.hasDiscordWebhook};}); res.setHeader('Content-Disposition','attachment; filename=minenode-bot-configs.json'); res.json({format:'minenode-bot-configs',version:1,exportedAt:nowIso(),profiles}); }));

async function writeProfile(
  user: AuthenticatedUser,
  id: string | null,
  body: any
): Promise<{ status: number; body: Record<string, any> }> {
  const existing = id ? await getProfileDoc(id) : null;
  if (id && !existing) return { status: 404, body: { error: 'Profile not found.' } };
  if (existing && existing.userId !== user.uid && user.role !== 'admin') return { status: 403, body: { error: 'Forbidden' } };

  const ownerId = existing?.userId ?? user.uid;
  const accessible = featuresFor(ownerId);
  const parsed = sanitizeProfileInput(body, { partial: !!existing, accessibleFeatures: accessible, existing: existing || undefined });
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };
  const { data, loginPassword, discordWebhookUrl, featureSecrets } = parsed.value;

  if (!existing) {
    const count = (await db.collection('botProfiles').where('userId', '==', ownerId).count().get()).data().count;
    if (count >= MAX_PROFILES_PER_USER) return { status: 400, body: { error: `Profile limit reached (${MAX_PROFILES_PER_USER}).` } };
  }
  // Re-check connection target whenever it changes.
  if (data.serverHost !== undefined || (!existing && data.serverHost)) {
    const check = await assertPublicHost(data.serverHost || existing!.serverHost);
    if (!check.ok) return { status: 400, body: { error: check.error } };
  }

  // --- secrets
  const profileId = id || `bot-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const secretsDocRef = db.collection('botSecrets').doc(profileId);
  const secrets: SecretDoc = (id ? await getSecretDoc(profileId) : null) || { userId: ownerId };
  let secretsChanged = false;
  if (loginPassword === null) { delete secrets.loginPassword; secretsChanged = true; }
  else if (typeof loginPassword === 'string') { secrets.loginPassword = encryptSecret(loginPassword); secretsChanged = true; }
  if (discordWebhookUrl === null) { delete secrets.discordWebhook; secretsChanged = true; }
  else if (typeof discordWebhookUrl === 'string') { secrets.discordWebhook = encryptSecret(discordWebhookUrl); secretsChanged = true; }

  // Alerts need a webhook. Turning them on without one is an error; removing the webhook turns them off.
  const wantsDiscord = (data.notifications ?? existing?.notifications)?.discordEnabled === true;
  if (wantsDiscord && !secrets.discordWebhook) {
    if (data.notifications?.discordEnabled) return { status: 400, body: { error: 'Add a Discord webhook URL before turning alerts on.' } };
    data.notifications = { ...(existing!.notifications as NotificationSettings), discordEnabled: false };
  }
  if (featureSecrets) {
    secrets.featureSecrets ||= {};
    for (const [fid, kv] of Object.entries(featureSecrets)) {
      for (const [k, v] of Object.entries(kv)) {
        secrets.featureSecrets[fid] ||= {};
        if (v === null) delete secrets.featureSecrets[fid][k];
        else secrets.featureSecrets[fid][k] = encryptSecret(v);
        secretsChanged = true;
      }
    }
    // Drop secrets of features that were deactivated / removed.
    const active = new Set((data.activeFeatures ?? existing?.activeFeatures) || []);
    for (const fid of Object.keys(secrets.featureSecrets)) if (!active.has(fid)) { delete secrets.featureSecrets[fid]; secretsChanged = true; }
  }
  if (secretsChanged) await secretsDocRef.set(secrets);

  const doc: Record<string, any> = {
    ...(existing || {}),
    ...data,
    id: undefined, // the id is the document key
    userId: ownerId,
    updatedAt: nowIso(),
  };
  if (!existing) { doc.createdAt = nowIso(); doc.status = 'stopped'; }
  doc.hasLoginPassword = !!secrets.loginPassword;
  doc.hasDiscordWebhook = !!secrets.discordWebhook;
  doc.featureSecretKeys = Object.fromEntries(Object.entries(secrets.featureSecrets || {}).map(([f, kv]) => [f, Object.keys(kv)]));
  delete doc.loginPassword;
  delete doc.discordWebhookUrl;

  await db.collection('botProfiles').doc(profileId).set(doc);
  ownerCache.delete(profileId);
  alertCache.delete(profileId);
  trackSchedule(profileId, doc as Partial<BotProfile>);

  // Apply live where possible.
  let restartRequired = false;
  const session = botManager.getSession(profileId);
  if (session) {
    const runtime = await loadRuntimeProfile(profileId);
    if (runtime) {
      botManager.updateAutomation(profileId, runtime);
      if (data.activeFeatures !== undefined || data.featureConfigs !== undefined || featureSecrets) botManager.applyFeatures(runtime);
    }
    restartRequired = ['serverHost', 'serverPort', 'botUsername', 'authType', 'version'].some((k) => (data as any)[k] !== undefined && (data as any)[k] !== (existing as any)?.[k]);
  }

  return { status: 200, body: { success: true, id: profileId, profile: { ...doc, id: profileId }, restartRequired } };
}

app.post('/api/profiles/import', verifyAuthToken, ah(async (req,res)=>{ const profiles=req.body?.profiles; if(!Array.isArray(profiles)||profiles.length>25)return res.status(400).json({error:'profiles must be an array of up to 25 bot configurations.'}); const results=[]; for(const profile of profiles){ const safe={...profile}; delete safe.id; delete safe.userId; delete safe.status; delete safe.hasLoginPassword; delete safe.hasDiscordWebhook; delete safe.featureSecretKeys; delete safe.loginPassword; delete safe.discordWebhookUrl; const r=await writeProfile(req.user!,null,safe); results.push(r.status===200?{success:true,id:r.body.id}:{success:false,error:r.body.error}); } res.json({success:results.every(x=>x.success),results}); }));

app.post('/api/profiles', verifyAuthToken, ah(async (req, res) => {
  const r = await writeProfile(req.user!, null, req.body);
  if (r.status === 200) recordActivity(req.user!.uid, req.user!.email, 'Create Bot Profile', 'bot', `Created profile "${r.body.profile.name}"`);
  res.status(r.status).json(r.body);
}));

app.put('/api/profiles/:id', verifyAuthToken, ah(async (req, res) => {
  const r = await writeProfile(req.user!, req.params.id, req.body);
  res.status(r.status).json(r.body);
}));

app.delete('/api/profiles/:id', verifyAuthToken, ah(async (req, res) => {
  const owner = await getProfileOwner(req.params.id);
  if (!owner) return res.status(404).json({ error: 'Profile not found.' });
  if (owner !== req.user!.uid && req.user!.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  await deleteProfileEverywhere(req.params.id);
  recordActivity(req.user!.uid, req.user!.email, 'Delete Bot Profile', 'bot', `Deleted profile ${req.params.id}`);
  res.json({ success: true });
}));

/** Copies a bot (settings, schedule, alerts and stored secrets) under a new id. The copy starts stopped. */
app.post('/api/profiles/:id/duplicate', verifyAuthToken, ah(async (req, res) => {
  const user = req.user!;
  const src = await getProfileDoc(req.params.id);
  if (!src) return res.status(404).json({ error: 'Profile not found.' });
  if (src.userId !== user.uid && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });

  const count = (await db.collection('botProfiles').where('userId', '==', src.userId).count().get()).data().count;
  if (count >= MAX_PROFILES_PER_USER) return res.status(400).json({ error: `Profile limit reached (${MAX_PROFILES_PER_USER}).` });

  const newId = `bot-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const copy: Record<string, any> = { ...src, name: `${src.name} copy`.slice(0, 64), status: 'stopped', createdAt: nowIso(), updatedAt: nowIso() };
  delete copy.id;
  delete copy.lastHeartbeat;
  // Two bots with the same schedule would start together and share one account slot: the copy starts unscheduled.
  if (copy.schedule) copy.schedule = { ...copy.schedule, enabled: false };
  const secrets = await getSecretDoc(src.id);
  if (secrets) await db.collection('botSecrets').doc(newId).set({ ...secrets, userId: src.userId });
  await db.collection('botProfiles').doc(newId).set(copy);
  recordActivity(user.uid, user.email, 'Duplicate Bot Profile', 'bot', `Duplicated "${src.name}"`, { profileId: newId });
  res.json({ success: true, id: newId, profile: { ...copy, id: newId } });
}));

// ----------------------------------------------------------------------------
// Bot control API
// ----------------------------------------------------------------------------
app.get('/api/bots', verifyAuthToken, (req, res) => {
  const user = req.user!;
  const all = botManager.getAllActiveBots();
  res.json(user.role === 'admin' ? all : all.filter((b) => b.userId === user.uid));
});

const profileIdFrom = (body: any): string | null => {
  const id = body?.profileId ?? body?.profile?.id;
  return typeof id === 'string' && id ? id : null;
};

app.post('/api/bots/start', verifyAuthToken, startLimiter, ah(async (req, res) => {
  const user = req.user!;
  const id = profileIdFrom(req.body);
  if (!id) return res.status(400).json({ error: 'Missing profileId.' });
  const r = await launchBot(user, id, 'start');
  recordActivity(user.uid, user.email, 'Start Bot', 'bot', `Start requested for profile ${id} (${r.status === 200 ? 'ok' : r.body.error})`);
  res.status(r.status).json(r.body);
}));

app.post('/api/bots/restart', verifyAuthToken, startLimiter, ah(async (req, res) => {
  const user = req.user!;
  const id = profileIdFrom(req.body);
  if (!id) return res.status(400).json({ error: 'Missing profileId.' });
  const r = await launchBot(user, id, 'restart');
  recordActivity(user.uid, user.email, 'Restart Bot', 'bot', `Restart requested for profile ${id}`);
  res.status(r.status).json(r.body);
}));

app.post('/api/bots/stop', verifyAuthToken, startLimiter, ah(async (req, res) => {
  const user = req.user!;
  const id = profileIdFrom(req.body);
  if (!id) return res.status(400).json({ error: 'Missing profileId' });

  const owner = await getProfileOwner(id);
  if (!owner) return res.status(404).json({ error: 'Profile not found.' });
  if (owner !== user.uid && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden: Cannot stop bots owned by another user.' });

  const result = botManager.stopBot(id, `Manual stop by ${user.email}`, { silent: true });
  await setProfileStatus(id, 'stopped'); // also clears "running" for bots that were only reconnecting
  recordActivity(user.uid, user.email, 'Stop Bot', 'bot', `Stopped bot session for profile ID ${id}`);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true, message: result.message });
}));

/** Start or stop all of the caller's bots (or a subset) in one request. Starts are staggered to avoid login throttling. */
app.post('/api/bots/bulk', verifyAuthToken, startLimiter, ah(async (req, res) => {
  const user = req.user!;
  const action = req.body?.action;
  if (action !== 'start' && action !== 'stop') return res.status(400).json({ error: 'Action must be "start" or "stop".' });

  const snap = await db.collection('botProfiles').where('userId', '==', user.uid).get();
  const mine = new Set<string>(snap.docs.map((d: any) => d.id));
  const wanted: string[] = Array.isArray(req.body?.ids)
    ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string' && mine.has(id))
    : Array.from(mine);

  const results: Array<{ id: string; ok: boolean; message?: string }> = [];
  for (const id of wanted.slice(0, 25)) {
    const session = botManager.getSession(id);
    const active = !!session && ['online', 'connecting', 'reconnecting'].includes(session.status);
    if (action === 'start') {
      if (active) { results.push({ id, ok: true, message: 'Already running.' }); continue; }
      const r = await launchBot(user, id, 'start');
      results.push({ id, ok: r.status === 200, message: r.status === 200 ? undefined : String(r.body.error || 'Could not start.') });
      if (r.status === 200) await sleep(750);
      if (r.status === 503) break; // maintenance or capacity: the remaining bots would fail the same way
    } else {
      if (active) botManager.stopBot(id, `Manual stop by ${user.email}`, { silent: true });
      await setProfileStatus(id, 'stopped');
      results.push({ id, ok: true });
    }
  }
  recordActivity(user.uid, user.email, action === 'start' ? 'Start All Bots' : 'Stop All Bots', 'bot', `${results.filter((r) => r.ok).length} of ${results.length} succeeded`);
  res.json({ success: true, results });
}));

// Everything below addresses one bot: authenticate, then verify ownership once.
app.use('/api/bots/:profileId', verifyAuthToken, ah(async (req, res, next) => {
  const owner = await getProfileOwner(req.params.profileId);
  if (!owner) return res.status(404).json({ error: 'Bot profile not found.' });
  if (owner !== req.user!.uid && req.user!.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  next();
}));

app.get('/api/bots/:profileId/state', (req, res) => res.json(botManager.getLiveState(req.params.profileId)));
app.get('/api/bots/:profileId/stats', ah(async (req, res) => {
  const owner = await getProfileOwner(req.params.profileId);
  res.json(await stats.summary(req.params.profileId, owner || req.user!.uid));
}));
app.get('/api/bots/:profileId/inventory', (req, res) => res.json(botManager.getInventory(req.params.profileId)));
app.get('/api/bots/:profileId/players', (req, res) => res.json(botManager.getPlayers(req.params.profileId)));
app.get('/api/bots/:profileId/logs', (req, res) => res.json(botManager.getConsoleLogs(req.params.profileId)));
app.post('/api/bots/:profileId/logs/clear', (req, res) => {
  botManager.clearConsole(req.params.profileId);
  res.json({ success: true });
});

const EQUIP_DESTINATIONS: Record<string, 'hand' | 'off-hand' | 'head' | 'torso' | 'legs' | 'feet'> = {
  hand: 'hand', 'off-hand': 'off-hand', offhand: 'off-hand', head: 'head', torso: 'torso', chest: 'torso', legs: 'legs', feet: 'feet',
};

app.post('/api/bots/:profileId/inventory/equip', ah(async (req, res) => {
  const slot = Number(req.body?.slot);
  const destination = EQUIP_DESTINATIONS[String(req.body?.destination || 'hand')];
  if (!Number.isInteger(slot) || slot < 0 || slot > 45 || !destination) return res.status(400).json({ error: 'Invalid slot or destination.' });
  const result = await botManager.equipInventoryItem(req.params.profileId, slot, destination);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true, message: result.message });
}));

app.post('/api/bots/:profileId/inventory/drop', ah(async (req, res) => {
  const slot = Number(req.body?.slot);
  const count = Math.min(64, Math.max(1, Math.floor(Number(req.body?.count) || 1)));
  if (!Number.isInteger(slot) || slot < 0 || slot > 45) return res.status(400).json({ error: 'Invalid slot.' });
  const result = await botManager.dropInventoryItem(req.params.profileId, slot, count);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true, message: result.message });
}));

app.post('/api/bots/:profileId/chat', chatLimiter, (req, res) => {
  const message = req.body?.message;
  if (typeof message !== 'string') return res.status(400).json({ error: 'Message must be a string.' });
  const result = botManager.sendChat(req.params.profileId, message);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true });
});

app.post('/api/bots/:profileId/login-now', chatLimiter, (req, res) => {
  const result = botManager.sendLoginNow(req.params.profileId);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true, message: result.message });
});

const CONTROLS = ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak'] as const;
app.post('/api/bots/:profileId/movement', moveLimiter, (req, res) => {
  const { control, state, stop } = req.body || {};
  if (stop) return res.json(botManager.stopMovement(req.params.profileId));
  if (!CONTROLS.includes(control) || typeof state !== 'boolean') return res.status(400).json({ error: 'Invalid movement control.' });
  const result = botManager.setMovement(req.params.profileId, control, state);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true });
});

// Automation / settings tweaks while a bot runs. Persisted (so they survive restarts) and applied live.
app.post('/api/bots/:profileId/automation', ah(async (req, res) => {
  const r = await writeProfile(req.user!, req.params.profileId, req.body);
  if (r.status !== 200) return res.status(r.status).json({ success: false, ...r.body });
  res.json({ success: true, message: 'Automation settings updated.' });
}));

app.post('/api/bots/:profileId/sync-packets', (req, res) => {
  const result = botManager.syncPackets(req.params.profileId);
  if (!result.success) return res.status(400).json({ error: result.message });
  res.json({ success: true, message: result.message });
});

// ----------------------------------------------------------------------------
// Fleet overview, activity feed, Discord test, support requests
// ----------------------------------------------------------------------------
app.get('/api/fleet/stats', verifyAuthToken, ah(async (req, res) => {
  const snap = await db.collection('botProfiles').where('userId', '==', req.user!.uid).get();
  const ids: string[] = snap.docs.map((d: any) => d.id);
  const owners = Object.fromEntries(ids.map((id) => [id, req.user!.uid]));
  res.json(await stats.summaries(ids, owners));
}));

app.get('/api/activity', verifyAuthToken, (req, res) => {
  const uid = req.user!.uid;
  const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit)) || 30));
  const merged = [...activityLogs.filter((l) => l.userId === uid), ...eventFeed.filter((l) => l.userId === uid)]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, limit);
  res.json(merged);
});

const alertTestLimiter = rateLimit({ windowMs: 60_000, max: 6, message: 'Too many test messages. Wait a minute and try again.' });
/** Sends a test message to a webhook: either a URL typed in the form, or the one already saved for a bot. */
app.post('/api/alerts/test', verifyAuthToken, alertTestLimiter, ah(async (req, res) => {
  const user = req.user!;
  const { profileId, url: typed } = req.body || {};
  let url: string | undefined;
  let name = 'your bot';
  let host = 'example.org';
  let port = 25565;

  if (typeof typed === 'string' && typed.trim()) {
    const v = validateDiscordWebhookUrl(typed);
    if (!v.ok) return res.status(400).json({ error: v.error });
    url = v.url;
  }
  if (typeof profileId === 'string' && profileId) {
    const owner = await getProfileOwner(profileId);
    if (!owner) return res.status(404).json({ error: 'Bot profile not found.' });
    if (owner !== user.uid && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const p = await getProfileDoc(profileId);
    if (p) { name = p.name; host = p.serverHost; port = p.serverPort; }
    if (!url) {
      const secrets = await getSecretDoc(profileId);
      if (secrets?.discordWebhook) { try { url = decryptSecret(secrets.discordWebhook); } catch { /* handled below */ } }
    }
  }
  if (!url) return res.status(400).json({ error: 'Paste a Discord webhook URL first.' });

  const result = await sendDiscord(url, buildDiscordPayload('test', { botName: name, host, port }));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ success: true, message: 'Test message sent. Check your Discord channel.' });
}));

const supportLimiter = rateLimit({ windowMs: 3_600_000, max: 8, message: 'You have sent several requests recently. Try again in a while.' });

app.get('/api/support', verifyAuthToken, ah(async (req, res) => {
  const snap = await db.collection('supportRequests').where('userId', '==', req.user!.uid).get();
  const list = snap.docs
    .map((d: any) => d.data() as SupportRequest)
    .sort((a: SupportRequest, b: SupportRequest) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50);
  res.json(list);
}));

app.post('/api/support', verifyAuthToken, supportLimiter, ah(async (req, res) => {
  const user = req.user!;
  const v = validateSupportInput(req.body, { botLimit: user.botLimit, featureLimit: user.featureLimit });
  if (!v.ok) return res.status(400).json({ error: v.error });

  const open = (await db.collection('supportRequests').where('userId', '==', user.uid).where('status', '==', 'open').count().get()).data().count;
  if (open >= MAX_OPEN_REQUESTS) {
    return res.status(400).json({ error: `You already have ${MAX_OPEN_REQUESTS} open requests. Wait for an answer before sending another.` });
  }

  let displayName: string | undefined;
  try { displayName = (await db.collection('users').doc(user.uid).get()).data()?.displayName; } catch { /* optional */ }
  const request: SupportRequest = {
    id: `sr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    userId: user.uid,
    userEmail: user.email,
    displayName,
    type: v.value.type,
    requestedValue: v.value.requestedValue,
    currentValue: v.value.type === 'bot_limit' ? user.botLimit : v.value.type === 'feature_limit' ? user.featureLimit : undefined,
    message: v.value.message,
    status: 'open',
    createdAt: nowIso(),
  };
  await db.collection('supportRequests').doc(request.id).set(request);
  recordActivity(user.uid, user.email, 'Support Request', 'user', `${request.type}${request.requestedValue ? ` (asks for ${request.requestedValue})` : ''}`);
  res.json({ success: true, request });
}));

// ----------------------------------------------------------------------------
// Custom features
// ----------------------------------------------------------------------------
function publicView(f: CustomFeature, user: AuthenticatedUser): CustomFeature {
  if (f.userId === user.uid || user.role === 'admin') return f;
  const { code, storagePath, downloadUrl, ...rest } = f as any; // other people's source is not exposed
  return rest as CustomFeature;
}

app.get('/api/features', verifyAuthToken, (req, res) => {
  const user = req.user!;
  const list: CustomFeature[] = [];
  for (const f of featuresStore.values()) {
    if (f.userId === user.uid || (f.isPublic && f.status === 'approved') || user.role === 'admin') list.push(publicView(f, user));
  }
  res.json(list);
});

async function storeFeatureZip(userId: string, featureId: string, buffer: Buffer): Promise<string> {
  const storagePath = `features/${userId}/${featureId}.zip`;
  try {
    // Stored privately (no public ACL): feature source is only served through the API.
    await storage.bucket().file(storagePath).save(buffer, { metadata: { contentType: 'application/zip' }, resumable: false });
    return storagePath;
  } catch (e: any) {
    console.warn('[Storage] Upload failed, proceeding with code-only storage:', e.message);
    return '';
  }
}

app.post('/api/features/upload', verifyAuthToken, uploadLimiter, upload.single('package'), ah(async (req, res) => {
  const user = req.user!;
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'No feature package ZIP uploaded.' });

  let count = 0;
  for (const f of featuresStore.values()) if (f.userId === user.uid) count++;
  if (count >= user.featureLimit && user.role !== 'admin') {
    return res.status(400).json({ error: `Feature upload limit reached (${user.featureLimit} max). Delete existing features or request a limit increase.` });
  }

  const parsed = await parseZipFeature(file.buffer);
  if (!parsed.valid || !parsed.manifest || !parsed.code) {
    recordActivity(user.uid, user.email, 'Feature Upload Failed', 'feature', `Validation failed: ${parsed.error}`);
    return res.status(400).json({ error: parsed.error });
  }

  const m = parsed.manifest;
  const featureId = `feat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const storagePath = await storeFeatureZip(user.uid, featureId, file.buffer);
  const feature: CustomFeature = {
    id: featureId,
    userId: user.uid,
    authorEmail: user.email,
    name: m.name,
    description: m.description || '',
    version: m.version,
    entryPoint: m.entryPoint,
    botApiVersion: m.botApiVersion || '1.0',
    permissions: m.permissions || [],
    configSchema: m.configSchema ? JSON.stringify(m.configSchema) : undefined,
    code: parsed.code,
    storagePath,
    downloadUrl: '',
    isPublic: false,
    status: 'private',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  featuresStore.set(featureId, feature);
  await persistFeature(feature);
  recordActivity(user.uid, user.email, 'Upload Feature', 'feature', `Uploaded "${feature.name}" v${feature.version} with permissions [${feature.permissions.join(', ')}]`);
  res.json({ success: true, feature });
}));

/** Upload a new version of an existing feature. Public features go back through moderation. */
app.post('/api/features/:featureId/update', verifyAuthToken, uploadLimiter, upload.single('package'), ah(async (req, res) => {
  const user = req.user!;
  const feat = featuresStore.get(req.params.featureId);
  if (!feat) return res.status(404).json({ error: 'Feature not found' });
  if (feat.userId === 'system' && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  if (feat.userId !== user.uid && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  if (!req.file) return res.status(400).json({ error: 'No feature package ZIP uploaded.' });

  const parsed = await parseZipFeature(req.file.buffer);
  if (!parsed.valid || !parsed.manifest || !parsed.code) return res.status(400).json({ error: parsed.error });
  const m = parsed.manifest;

  const storagePath = await storeFeatureZip(feat.userId, feat.id, req.file.buffer);
  Object.assign(feat, {
    name: m.name,
    description: m.description || '',
    version: m.version,
    entryPoint: m.entryPoint,
    botApiVersion: m.botApiVersion || '1.0',
    permissions: m.permissions || [],
    configSchema: m.configSchema ? JSON.stringify(m.configSchema) : undefined,
    code: parsed.code,
    storagePath: storagePath || feat.storagePath,
  } as Partial<CustomFeature>);
  if (feat.isPublic && user.role !== 'admin') feat.status = 'pending'; // new code needs a new review
  botManager.unloadFeatureEverywhere(feat.id); // running bots pick the new code up on next feature reload / restart
  await persistFeature(feat);
  recordActivity(user.uid, user.email, 'Update Feature', 'feature', `Updated "${feat.name}" to v${feat.version}`);
  res.json({ success: true, feature: feat });
}));

app.delete('/api/features/:featureId', verifyAuthToken, ah(async (req, res) => {
  const user = req.user!;
  const feat = featuresStore.get(req.params.featureId);
  if (!feat) return res.status(404).json({ error: 'Feature not found' });
  if (feat.userId !== user.uid && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  await deleteFeatureEverywhere(feat);
  recordActivity(user.uid, user.email, 'Delete Feature', 'feature', `Deleted feature "${feat.name}" (${feat.id})`);
  res.json({ success: true });
}));

app.post('/api/features/:featureId/submit-public', verifyAuthToken, ah(async (req, res) => {
  const user = req.user!;
  const feat = featuresStore.get(req.params.featureId);
  if (!feat) return res.status(404).json({ error: 'Feature not found' });
  if (feat.userId !== user.uid && user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  if (!globalSettings.allowPublicSubmissions && user.role !== 'admin') {
    return res.status(403).json({ error: 'Public feature submissions are currently disabled by the administrators.' });
  }
  if (feat.status === 'pending' || feat.status === 'approved') return res.status(400).json({ error: `Feature is already ${feat.status}.` });

  feat.isPublic = true;
  feat.status = 'pending';
  await persistFeature(feat);
  recordActivity(user.uid, user.email, 'Submit Feature Public', 'feature', `Submitted "${feat.name}" for public moderation`);
  res.json({ success: true, feature: feat });
}));

// ----------------------------------------------------------------------------
// Admin
// ----------------------------------------------------------------------------
const admin = express.Router();
admin.use(verifyAuthToken, requireAdmin);

admin.get('/overview', ah(async (_req, res) => {
  const all = botManager.getAllActiveBots();
  let totalUsers = 0, suspendedUsers = 0, adminUsers = 0, totalProfiles = 0, openSupportRequests = 0;
  try {
    const workspaces = await db.collection('workspaces').get();
    totalUsers = workspaces.size;
    suspendedUsers = workspaces.docs.filter((d:any)=>d.data()?.active===false).length;
    adminUsers = 1;
    totalProfiles = (await db.collection('botProfiles').count().get()).data().count;
    openSupportRequests = (await db.collection('supportRequests').where('status', '==', 'open').count().get()).data().count;
  } catch { /* directory unavailable */ }
  res.json({
    totalUsers, suspendedUsers, adminUsers, totalProfiles, openSupportRequests,
    activeBots: all.length,
    runningBots: all.filter((b) => b.status === 'online').length,
    pendingFeatures: Array.from(featuresStore.values()).filter((f) => f.status === 'pending').length,
    workerHealth: 'healthy',
    systemStatus: 'Operational',
  });
}));

admin.get('/workspaces', ah(async (_req,res)=>{ const snap=await db.collection('workspaces').get(); const rows=await Promise.all(snap.docs.map(async(d:any)=>{const id=d.id; const [profiles,support]=await Promise.all([db.collection('botProfiles').where('userId','==',id).get(),db.collection('supportRequests').where('userId','==',id).get()]); return {id,...d.data(),profileCount:profiles.size,featureCount:Array.from(featuresStore.values()).filter(f=>f.userId===id).length,supportCount:support.size};})); res.json(rows); }));
admin.patch('/workspaces/:id', ah(async (req,res)=>{ const ref=db.collection('workspaces').doc(req.params.id); const snap=await ref.get(); if(!snap.exists)return res.status(404).json({error:'Workspace not found'}); const patch:any={}; if(typeof req.body?.name==='string')patch.name=req.body.name.slice(0,48); if(typeof req.body?.active==='boolean')patch.active=req.body.active; await ref.update(patch); res.json({success:true}); }));
admin.post('/workspaces/:id/reset', ah(async (req,res)=>{ const id=req.params.id; if(id==='master')return res.status(400).json({error:'The Master Admin workspace cannot be reset here.'}); const [profiles,support,logs]=await Promise.all([db.collection('botProfiles').where('userId','==',id).get(),db.collection('supportRequests').where('userId','==',id).get(),db.collection('activityLogs').where('userId','==',id).get()]); for(const d of profiles.docs){ await deleteProfileEverywhere(d.id); } for(const f of Array.from(featuresStore.values()).filter(x=>x.userId===id)){ await deleteFeatureEverywhere(f); } for(const d of support.docs) await db.collection('supportRequests').doc(d.id).delete(); for(const d of logs.docs) await db.collection('activityLogs').doc(d.id).delete(); await db.collection('workspaces').doc(id).update({lastResetAt:nowIso()}); recordActivity(req.user!.uid,req.user!.email,'Reset Workspace','admin',`Reset workspace ${id}`); res.json({success:true}); }));

admin.get('/bots', (_req, res) => res.json(botManager.getAllActiveBots()));

admin.post('/bots/:profileId/action', ah(async (req, res) => {
  const { profileId } = req.params;
  if (req.body?.action === 'stop') {
    const result = botManager.stopBot(profileId, 'Stopped by Administrator', { silent: true });
    await setProfileStatus(profileId, 'stopped');
    recordActivity(req.user!.uid, req.user!.email, 'Admin Stop Bot', 'admin', `Force stopped bot profile ${profileId}`);
    return res.json(result);
  }
  res.status(400).json({ error: 'Unsupported action' });
}));

admin.get('/features', (_req, res) => res.json(Array.from(featuresStore.values())));

admin.post('/features/:featureId/moderate', ah(async (req, res) => {
  const { featureId } = req.params;
  const { status, action } = req.body || {};
  const feat = featuresStore.get(featureId);
  if (!feat) return res.status(404).json({ error: 'Feature not found' });

  if (action === 'delete') {
    await deleteFeatureEverywhere(feat);
    recordActivity(req.user!.uid, req.user!.email, 'Admin Delete Feature', 'admin', `Deleted feature ${featureId} ("${feat.name}")`);
    return res.json({ success: true, message: 'Feature removed permanently.' });
  }

  if (status && ['approved', 'rejected', 'suspended', 'private'].includes(status)) {
    feat.status = status;
    if (status === 'approved') feat.isPublic = true;
    if (status === 'private') feat.isPublic = false;
    if (status !== 'approved') botManager.unloadFeatureEverywhere(feat.id); // stop running copies that are no longer allowed
    await persistFeature(feat);
    recordActivity(req.user!.uid, req.user!.email, 'Moderate Feature', 'admin', `Feature "${feat.name}" set to ${status}`);
    return res.json({ success: true, feature: feat });
  }
  res.status(400).json({ error: 'Invalid moderation parameters' });
}));

/** Activity log with optional filters: ?category=bot&q=text&limit=200 */
function filterLogs(query: Request['query']): ActivityLog[] {
  let list = activityLogs;
  const category = String(query.category || '');
  if (category) list = list.filter((l) => l.category === category);
  const q = String(query.q || '').trim().toLowerCase();
  if (q) list = list.filter((l) => `${l.action} ${l.details} ${l.userEmail}`.toLowerCase().includes(q));
  return list.slice(0, Math.min(500, Math.max(1, Math.floor(Number(query.limit)) || 500)));
}
admin.get('/logs', (req, res) => res.json(filterLogs(req.query)));

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`; // also defuses spreadsheet formula injection
admin.get('/logs.csv', (req, res) => {
  const rows = filterLogs(req.query).map((l) => [l.timestamp, l.category, l.action, l.userEmail, l.details].map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="minenode-activity.csv"');
  res.send(['time,category,action,user,details', ...rows].join('\n'));
});

admin.get('/settings', (_req, res) => res.json({ settings: globalSettings }));
admin.post('/settings', ah(async (req, res) => {
  const r = sanitizeSettingsPatch(req.body);
  if (!r.ok) return res.status(400).json({ error: r.error });
  Object.assign(globalSettings, r.patch);
  await saveSettings();
  invalidateUserCache();
  recordActivity(req.user!.uid, req.user!.email, 'Update Global Settings', 'admin', `Updated platform settings: ${JSON.stringify(r.patch)}`);
  res.json({ success: true, settings: globalSettings });
}));

// ---- support requests (users ask for more bots / features / help)
admin.get('/support', ah(async (req, res) => {
  const status = String(req.query.status || '');
  let query: any = db.collection('supportRequests');
  if (['open', 'approved', 'rejected'].includes(status)) query = query.where('status', '==', status);
  const snap = await query.limit(300).get();
  const list = snap.docs
    .map((d: any) => d.data() as SupportRequest)
    .sort((a: SupportRequest, b: SupportRequest) => b.createdAt.localeCompare(a.createdAt));
  res.json(list);
}));

admin.post('/support/:id/resolve', ah(async (req, res) => {
  const ref = db.collection('supportRequests').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists) return res.status(404).json({ error: 'Request not found.' });
  const request = snap.data() as SupportRequest;

  const v = validateResolution(req.body, request);
  if (!v.ok) return res.status(request.status !== 'open' ? 409 : 400).json({ error: v.error });
  const { action, note, value } = v.value;

  const patch: Partial<SupportRequest> = {
    status: action === 'approve' ? 'approved' : 'rejected',
    adminNote: note,
    resolvedAt: nowIso(),
    resolvedBy: req.user!.email,
  };
  const field = LIMIT_FIELD[request.type];
  if (action === 'approve' && field && value !== undefined) {
    const userRef = db.collection('users').doc(request.userId);
    if (!(await userRef.get()).exists) return res.status(404).json({ error: 'This user no longer exists.' });
    await userRef.update({ [field]: value, updatedAt: nowIso() });
    invalidateUserCache(request.userId);
    patch.grantedValue = value;
  }
  await ref.update(patch);
  recordActivity(
    req.user!.uid, req.user!.email,
    action === 'approve' ? 'Support Request Approved' : 'Support Request Rejected', 'admin',
    `${request.userEmail}: ${request.type}${patch.grantedValue !== undefined ? ` set to ${patch.grantedValue}` : ''}`
  );
  res.json({ success: true, request: { ...request, ...patch } });
}));

app.use('/api/admin', admin);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Central error handler: never leave a request hanging or leak stack traces.
app.use('/api', (err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err?.name === 'MulterError') return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 5 MB).' : err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
  console.error(`[API Error] ${req.method} ${req.path}:`, err?.message || err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Internal server error. Check Railway Variables and the persistent data volume.' });
});

// ----------------------------------------------------------------------------
// Socket.IO – authenticated, per-bot ownership checks
// ----------------------------------------------------------------------------
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) return next(new Error('unauthorized'));
    socket.data.user = await authenticateToken(token);
    next();
  } catch (e: any) {
    next(new Error(e?.message || 'unauthorized'));
  }
});

io.on('connection', (socket) => {
  const user: AuthenticatedUser = socket.data.user;
  socket.join(`user:${user.uid}`);

  socket.on('join:bot', async (profileId: string) => {
    try {
      if (typeof profileId !== 'string') return;
      const owner = await getProfileOwner(profileId);
      if (!owner || (owner !== user.uid && user.role !== 'admin')) {
        socket.emit('bot:error', { profileId, error: 'Forbidden' });
        return;
      }
      socket.join(`bot:${profileId}`);
      socket.emit('bot:state', botManager.getLiveState(profileId));
      socket.emit('bot:logs:init', { profileId, logs: botManager.getConsoleLogs(profileId) });
      socket.emit('bot:players', { profileId, players: botManager.getPlayers(profileId) });
    } catch { /* ignore */ }
  });

  socket.on('leave:bot', (profileId: string) => {
    if (typeof profileId === 'string') socket.leave(`bot:${profileId}`);
  });
});

// ----------------------------------------------------------------------------
// Static assets / Vite
// ----------------------------------------------------------------------------
async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
    console.log('[Server] Running in DEVELOPMENT mode.');
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (!fs.existsSync(distPath)) {
      console.log('[Server] Production "dist" folder missing. Starting automatic build...');
      try {
        execSync('npm run build', { stdio: 'inherit', cwd: __dirname });
        console.log('[Server] Build completed successfully.');
      } catch {
        console.error('[Server] Automatic build failed. Please run "npm run build" manually.');
        process.exit(1);
      }
    }
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distPath, 'index.html');
      if (fs.existsSync(indexPath)) res.sendFile(indexPath);
      else res.status(500).send('Production build error: index.html missing.');
    });
    console.log('[Server] Running in PRODUCTION mode.');
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`MineNode Minecraft Bot Hosting Server active on port ${PORT}`);
  });
}

const shutdown = (label: string) => () => {
  console.log(label);
  scheduler.stop();
  botManager.shutdownAll(); // keeps local store status "running" so bots are recovered on next boot
  // Give the availability stats a moment to reach local store, then exit regardless.
  void Promise.race([stats.flush(), sleep(2500)]).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown('Stopping all bot processes and exiting gracefully...'));
process.on('SIGTERM', shutdown('Terminating worker processes...'));

void bootstrapped;
startServer().catch((err) => {
  console.error('Server failed to start:', err);
});

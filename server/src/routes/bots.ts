import { z } from 'zod';
import { Router } from 'express';
import { asyncHandler, HttpError, parse } from '../lib/errors.js';
import { assertPublicHost } from '../lib/net.js';
import { col, deleteByQuery, effectiveLimits, getConfig, now } from '../lib/store.js';
import { requireAuth, maintenanceGuard } from '../middleware/auth.js';
import { manager } from '../bots/manager.js';
import type { BotProfile } from '../bots/session.js';

const router = Router();
router.use(requireAuth, maintenanceGuard);

const reconnectSchema = z.object({
  enabled: z.boolean().default(true),
  delaySec: z.number().int().min(3).max(3600).default(15),
  maxDelaySec: z.number().int().min(3).max(7200).default(300),
  maxAttempts: z.number().int().min(0).max(1000).default(0),
  backoff: z.boolean().default(true),
  kickCooldownSec: z.number().int().min(0).max(3600).default(30),
});

const automationSchema = z.object({
  autoEat: z.object({ enabled: z.boolean(), hungerThreshold: z.number().int().min(1).max(19) }).default({ enabled: false, hungerThreshold: 14 }),
  autoArmor: z.object({ enabled: z.boolean() }).default({ enabled: false }),
  autoTotem: z.object({ enabled: z.boolean() }).default({ enabled: false }),
  antiAfk: z
    .object({ enabled: z.boolean(), minIntervalSec: z.number().int().min(5).max(600), maxIntervalSec: z.number().int().min(5).max(900) })
    .default({ enabled: false, minIntervalSec: 20, maxIntervalSec: 60 }),
  guardMode: z.object({ enabled: z.boolean(), range: z.number().min(2).max(6) }).default({ enabled: false, range: 4 }),
  autoFish: z.object({ enabled: z.boolean() }).default({ enabled: false }),
  authMe: z.object({ enabled: z.boolean() }).default({ enabled: false }),
  humanize: z
    .object({ enabled: z.boolean(), lookSteps: z.number().int().min(1).max(20), jitterPct: z.number().int().min(0).max(50) })
    .default({ enabled: true, lookSteps: 6, jitterPct: 20 }),
  respawnGraceSec: z.number().int().min(0).max(30).default(5),
  uploadLogs: z.boolean().default(false),
});

const host = z
  .string()
  .trim()
  .min(3)
  .max(253)
  .regex(/^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$|^[0-9a-fA-F:]+$/, 'Invalid host');

const baseFields = {
  name: z.string().trim().min(1).max(32),
  host,
  port: z.number().int().min(1).max(65535).default(25565),
  version: z.string().trim().regex(/^(auto|\d+\.\d+(\.\d+)?)$/, 'Use "auto" or a version like 1.20.4').default('auto'),
  username: z.string().regex(/^[A-Za-z0-9_]{3,16}$/, 'Minecraft usernames are 3-16 letters, numbers or underscores'),
  reconnect: reconnectSchema.default({}),
  automation: automationSchema.default({}),
  authmePassword: z.string().max(64).optional(),
};
const createSchema = z.object(baseFields);
const patchSchema = z.object({
  name: baseFields.name.optional(),
  host: baseFields.host.optional(),
  port: z.number().int().min(1).max(65535).optional(),
  version: baseFields.version.optional(),
  username: baseFields.username.optional(),
  reconnect: reconnectSchema.partial().optional(),
  automation: z.record(z.any()).optional(),
  authmePassword: z.string().max(64).optional(),
});

function pub(id: string, d: any) {
  const live = manager.get(id);
  return {
    id,
    name: d.name, host: d.host, port: d.port, version: d.version, username: d.username,
    reconnect: d.reconnect, automation: d.automation,
    hasAuthmePassword: !!d.hasAuthmePassword,
    createdAt: d.createdAt, updatedAt: d.updatedAt, lastOnlineAt: d.lastOnlineAt ?? null,
    lastLogUpload: d.lastLogUpload ?? null,
    desiredRunning: !!d.desiredRunning,
    status: live ? live.status : 'offline', // live in-memory status is the source of truth
    lastError: live?.lastError ?? d.lastError ?? null,
    nextReconnectAt: live?.nextReconnectAt ?? null,
  };
}

async function owned(uid: string, id: string) {
  const snap = await col.bots.doc(id).get();
  if (!snap.exists || (snap.data() as any).ownerId !== uid) throw new HttpError(404, 'Bot not found');
  return { ref: snap.ref, data: snap.data() as any };
}

export const toProfile = (id: string, d: any): BotProfile => ({
  id, ownerId: d.ownerId, name: d.name, host: d.host, port: d.port, version: d.version, username: d.username,
  reconnect: d.reconnect, automation: d.automation,
});

router.get('/', asyncHandler(async (req, res) => {
  const snap = await col.bots.where('ownerId', '==', req.user!.uid).get();
  const bots = snap.docs.map((d) => pub(d.id, d.data())).sort((a, b) => b.createdAt - a.createdAt);
  res.json({ bots });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const uid = req.user!.uid;
  const since = now() - 7 * 86400_000;
  const [bots, logs] = await Promise.all([
    col.bots.where('ownerId', '==', uid).get(),
    col.botLogs.where('ownerId', '==', uid).where('at', '>=', since).get(),
  ]);
  const days: { day: string; events: number; errors: number }[] = [];
  for (let i = 6; i >= 0; i--) days.push({ day: new Date(now() - i * 86400_000).toISOString().slice(0, 10), events: 0, errors: 0 });
  logs.docs.forEach((l) => {
    const d = l.data() as any;
    const k = days.find((x) => x.day === new Date(d.at).toISOString().slice(0, 10));
    if (k) { k.events++; if (d.level === 'error') k.errors++; }
  });
  const statuses = bots.docs.map((d) => manager.statusOf(d.id));
  res.json({
    total: bots.size,
    online: statuses.filter((s) => s === 'online').length,
    connecting: statuses.filter((s) => s === 'connecting' || s === 'reconnecting').length,
    errored: statuses.filter((s) => s === 'error').length,
    activity: days,
  });
}));

router.post('/', asyncHandler(async (req, res) => {
  const uid = req.user!.uid;
  const body = parse(createSchema, req.body);
  const limits = await effectiveLimits(req.user!.doc);
  const existing = await col.bots.where('ownerId', '==', uid).get();
  if (existing.size >= limits.maxBots) throw new HttpError(403, `Your plan allows ${limits.maxBots} bot profile(s). Upgrade to add more.`, { code: 'PLAN_LIMIT' });
  if (existing.docs.some((d) => (d.data() as any).name.toLowerCase() === body.name.toLowerCase())) throw new HttpError(409, 'You already have a bot with that name');
  await assertPublicHost(body.host);

  const { authmePassword, ...rest } = body;
  const ref = col.bots.doc();
  const t = now();
  await ref.create({ ...rest, ownerId: uid, status: 'offline', desiredRunning: false, hasAuthmePassword: !!authmePassword, createdAt: t, updatedAt: t });
  if (authmePassword) await col.botSecrets.doc(ref.id).set({ ownerId: uid, authmePassword });
  res.status(201).json({ bot: pub(ref.id, (await ref.get()).data()) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const { data } = await owned(req.user!.uid, req.params.id);
  res.json({ bot: pub(req.params.id, data) });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const { ref, data } = await owned(req.user!.uid, req.params.id);
  const body = parse(patchSchema, req.body);
  const next: any = { ...data };
  let needsRestart = false;
  for (const k of ['name', 'host', 'port', 'version', 'username'] as const) {
    if (body[k] !== undefined && body[k] !== data[k]) {
      next[k] = body[k];
      if (k !== 'name') needsRestart = true;
    }
  }
  if (next.name !== data.name) {
    const dupes = await col.bots.where('ownerId', '==', req.user!.uid).get();
    if (dupes.docs.some((d) => d.id !== ref.id && (d.data() as any).name.toLowerCase() === next.name.toLowerCase())) throw new HttpError(409, 'You already have a bot with that name');
  }
  if (next.host !== data.host) await assertPublicHost(next.host);
  if (body.reconnect) next.reconnect = parse(reconnectSchema, { ...data.reconnect, ...body.reconnect });
  if (body.automation) {
    // group-level merge, then full validation
    next.automation = parse(automationSchema, { ...data.automation, ...body.automation });
  }
  next.updatedAt = now();

  let secrets: { authmePassword?: string } | undefined;
  if (body.authmePassword !== undefined) {
    if (body.authmePassword === '') {
      await col.botSecrets.doc(ref.id).delete();
      next.hasAuthmePassword = false;
      secrets = { authmePassword: '' };
    } else {
      await col.botSecrets.doc(ref.id).set({ ownerId: req.user!.uid, authmePassword: body.authmePassword });
      next.hasAuthmePassword = true;
      secrets = { authmePassword: body.authmePassword };
    }
  }
  await ref.set(next);
  manager.updateProfile(toProfile(ref.id, next), secrets);
  res.json({ bot: pub(ref.id, next), needsRestart: needsRestart && manager.isActive(ref.id) });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const { ref } = await owned(req.user!.uid, req.params.id);
  await manager.remove(ref.id);
  await Promise.all([
    deleteByQuery(col.installed.where('botId', '==', ref.id)),
    deleteByQuery(col.botLogs.where('botId', '==', ref.id)),
    col.botSecrets.doc(ref.id).delete(),
  ]);
  await ref.delete();
  res.json({ ok: true });
}));

router.post('/:id/start', asyncHandler(async (req, res) => {
  const user = req.user!;
  const { ref, data } = await owned(user.uid, req.params.id);
  if (manager.isActive(ref.id)) return res.json({ bot: pub(ref.id, data) });
  const [limits, cfg] = await Promise.all([effectiveLimits(user.doc), getConfig()]);
  if (manager.activeCountFor(user.uid) >= limits.maxRunningBots) throw new HttpError(403, `Your plan allows ${limits.maxRunningBots} running bot(s) at once.`, { code: 'PLAN_LIMIT' });
  if (manager.activeCount() >= cfg.globalMaxRunningBots) throw new HttpError(503, 'The platform is at capacity. Please try again later.', { code: 'CAPACITY' });
  await assertPublicHost(data.host);
  await ref.update({ desiredRunning: true });
  await manager.start(toProfile(ref.id, data));
  res.json({ bot: pub(ref.id, { ...data, desiredRunning: true }) });
}));

router.post('/:id/stop', asyncHandler(async (req, res) => {
  const { ref, data } = await owned(req.user!.uid, req.params.id);
  await ref.update({ desiredRunning: false });
  await manager.stop(ref.id);
  res.json({ bot: pub(ref.id, { ...data, desiredRunning: false }) });
}));

router.post('/:id/restart', asyncHandler(async (req, res) => {
  const user = req.user!;
  const { ref, data } = await owned(user.uid, req.params.id);
  await assertPublicHost(data.host);
  if (!manager.isActive(ref.id)) {
    const limits = await effectiveLimits(user.doc);
    if (manager.activeCountFor(user.uid) >= limits.maxRunningBots) throw new HttpError(403, `Your plan allows ${limits.maxRunningBots} running bot(s) at once.`, { code: 'PLAN_LIMIT' });
  }
  await ref.update({ desiredRunning: true });
  await manager.restart(toProfile(ref.id, data));
  res.json({ bot: pub(ref.id, { ...data, desiredRunning: true }) });
}));

router.post('/:id/chat', asyncHandler(async (req, res) => {
  const { ref } = await owned(req.user!.uid, req.params.id);
  const { message } = parse(z.object({ message: z.string().min(1).max(256) }), req.body);
  try {
    await manager.say(ref.id, message);
  } catch (e: any) {
    throw new HttpError(409, e.message);
  }
  res.json({ ok: true });
}));

router.get('/:id/state', asyncHandler(async (req, res) => {
  const { ref } = await owned(req.user!.uid, req.params.id);
  res.json({ snapshot: manager.snapshot(ref.id) });
}));

router.get('/:id/logs', asyncHandler(async (req, res) => {
  const { ref } = await owned(req.user!.uid, req.params.id);
  const limit = Math.min(Number(req.query.limit) || 100, 300);
  try {
    const snap = await col.botLogs.where('botId', '==', ref.id).orderBy('at', 'desc').limit(limit).get();
    res.json({ logs: snap.docs.map((d) => { const x = d.data() as any; return { id: d.id, level: x.level, message: x.message, at: x.at }; }) });
  } catch (e: any) {
    if (e?.code === 9) throw new HttpError(500, 'Firestore index missing: run "firebase deploy --only firestore:indexes" (see docs/SETUP.md).');
    throw e;
  }
}));

export default router;

import { z } from 'zod';
import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth } from '../firebase-admin.js';
import { asyncHandler, HttpError, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { col, deleteByQuery, getConfig, now, setConfig } from '../lib/store.js';
import { PERMISSIONS, ROLE_RANK, permissionsFor, type Role } from '../lib/permissions.js';
import { requireAuth, requirePermission, requireStaff, syncClaims } from '../middleware/auth.js';
import { manager } from '../bots/manager.js';
import { disconnectUser, socketClientCount } from '../socket.js';
import { featureInput, pubFeature } from './features.js';
import { validateFeatureConfig } from '../bots/features.js';

const router = Router();
router.use(requireAuth, requireStaff);

const rank = (r: Role) => ROLE_RANK[r] ?? 0;
const slim = (d: any) => ({ uid: d.uid, email: d.email, displayName: d.displayName, role: d.role, plan: d.plan, status: d.status, statusReason: d.statusReason ?? null, limits: d.limits ?? {}, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt });

router.get('/me', (req, res) => res.json({ role: req.user!.role, permissions: permissionsFor(req.user!.role), all: PERMISSIONS }));

// ---------- overview ----------
router.get('/overview', requirePermission('system.view'), asyncHandler(async (_req, res) => {
  const since = now() - 14 * 86400_000;
  const [users, bots, pending, tickets, recent, plans] = await Promise.all([
    col.users.count().get(),
    col.bots.count().get(),
    col.features.where('status', '==', 'pending').count().get(),
    col.tickets.where('status', '==', 'open').count().get(),
    col.users.where('createdAt', '>=', since).get(),
    col.plans.get(),
  ]);
  const days: { day: string; signups: number }[] = [];
  for (let i = 13; i >= 0; i--) days.push({ day: new Date(now() - i * 86400_000).toISOString().slice(0, 10), signups: 0 });
  recent.docs.forEach((d) => { const k = days.find((x) => x.day === new Date((d.data() as any).createdAt).toISOString().slice(0, 10)); if (k) k.signups++; });
  const planCounts = await Promise.all(plans.docs.map(async (p) => ({ plan: p.id, users: (await col.users.where('plan', '==', p.id).count().get()).data().count })));
  const [suspended, banned] = await Promise.all([col.users.where('status', '==', 'suspended').count().get(), col.users.where('status', '==', 'banned').count().get()]);
  res.json({
    totals: { users: users.data().count, bots: bots.data().count, runningBots: manager.activeCount(), pendingFeatures: pending.data().count, openTickets: tickets.data().count, suspended: suspended.data().count, banned: banned.data().count },
    signups: days, planCounts,
  });
}));

// ---------- users ----------
router.get('/users', requirePermission('users.view'), asyncHandler(async (req, res) => {
  const q = String(req.query.q ?? '').toLowerCase().trim();
  const { status, role, plan } = req.query as Record<string, string | undefined>;
  const snap = await col.users.orderBy('createdAt', 'desc').limit(500).get();
  let list = snap.docs.map((d) => slim(d.data()));
  if (q) list = list.filter((u) => `${u.email} ${u.displayName} ${u.uid}`.toLowerCase().includes(q));
  if (status) list = list.filter((u) => u.status === status);
  if (role) list = list.filter((u) => u.role === role);
  if (plan) list = list.filter((u) => u.plan === plan);
  res.json({ users: list, note: snap.size === 500 ? 'Showing the 500 newest users. Use search by exact email/uid for older accounts.' : null });
}));

router.get('/users/:uid', requirePermission('users.view'), asyncHandler(async (req, res) => {
  const s = await col.users.doc(req.params.uid).get();
  if (!s.exists) throw new HttpError(404, 'User not found');
  const [bots, tickets] = await Promise.all([col.bots.where('ownerId', '==', s.id).get(), col.tickets.where('ownerId', '==', s.id).get()]);
  res.json({
    user: slim(s.data()),
    bots: bots.docs.map((d) => ({ id: d.id, name: (d.data() as any).name, host: (d.data() as any).host, status: manager.statusOf(d.id) })),
    tickets: tickets.docs.map((d) => ({ id: d.id, subject: (d.data() as any).subject, status: (d.data() as any).status })),
  });
}));

async function targetUser(actorRole: Role, actorUid: string, uid: string) {
  if (uid === actorUid) throw new HttpError(400, 'You cannot perform this action on your own account');
  const s = await col.users.doc(uid).get();
  if (!s.exists) throw new HttpError(404, 'User not found');
  const d = s.data() as any;
  if (rank(d.role) >= rank(actorRole)) throw new HttpError(403, 'You cannot manage an account with equal or higher privileges');
  return { ref: s.ref, d };
}

router.patch('/users/:uid/status', requirePermission('users.moderate'), asyncHandler(async (req, res) => {
  const a = req.user!;
  const { status, reason } = parse(z.object({ status: z.enum(['active', 'suspended', 'banned']), reason: z.string().trim().max(300).optional() }), req.body);
  const { ref, d } = await targetUser(a.role, a.uid, req.params.uid);
  await ref.update({ status, statusReason: status === 'active' ? FieldValue.delete() : reason ?? null });
  if (status !== 'active') {
    await manager.stopAllForOwner(d.uid, `Account ${status} by administrator`);
    const bots = await col.bots.where('ownerId', '==', d.uid).get();
    await Promise.all(bots.docs.map((b) => b.ref.update({ desiredRunning: false })));
    await adminAuth.revokeRefreshTokens(d.uid);
    disconnectUser(d.uid);
  }
  await adminAuth.updateUser(d.uid, { disabled: status === 'banned' });
  await audit(a, `user.${status === 'active' ? 'reactivate' : status === 'banned' ? 'ban' : 'suspend'}`, { type: 'user', id: d.uid }, { reason: reason ?? null, email: d.email });
  res.json({ ok: true });
}));

router.patch('/users/:uid/role', requirePermission('roles.assign'), asyncHandler(async (req, res) => {
  const a = req.user!;
  const { role } = parse(z.object({ role: z.enum(['user', 'support', 'admin', 'superadmin']) }), req.body);
  const { ref, d } = await targetUser(a.role, a.uid, req.params.uid);
  if (rank(role) > rank(a.role)) throw new HttpError(403, 'You cannot assign a role above your own');
  await ref.update({ role });
  await syncClaims(d.uid, role);
  await adminAuth.revokeRefreshTokens(d.uid); // forces re-login so old claims stop working
  disconnectUser(d.uid);
  await audit(a, 'user.role', { type: 'user', id: d.uid }, { from: d.role, to: role, email: d.email });
  res.json({ ok: true });
}));

router.patch('/users/:uid/plan', requirePermission('users.plan'), asyncHandler(async (req, res) => {
  const a = req.user!;
  const body = parse(z.object({ plan: z.string().min(1).optional(), limits: z.object({ maxBots: z.number().int().min(0).max(1000), maxRunningBots: z.number().int().min(0).max(1000), maxInstalledFeatures: z.number().int().min(0).max(1000), maxCustomFeatures: z.number().int().min(0).max(1000) }).partial().optional() }), req.body);
  const s = await col.users.doc(req.params.uid).get();
  if (!s.exists) throw new HttpError(404, 'User not found');
  const patch: any = {};
  if (body.plan) {
    if (!(await col.plans.doc(body.plan).get()).exists) throw new HttpError(400, 'Unknown plan');
    patch.plan = body.plan;
  }
  if (body.limits) patch.limits = body.limits; // per-user overrides; {} clears them
  await s.ref.update(patch);
  await audit(a, 'user.plan', { type: 'user', id: s.id }, patch);
  res.json({ ok: true });
}));

// ---------- bots across all users ----------
router.get('/bots', requirePermission('bots.monitor'), asyncHandler(async (_req, res) => {
  const snap = await col.bots.orderBy('createdAt', 'desc').limit(500).get();
  const ownerIds = [...new Set(snap.docs.map((d) => (d.data() as any).ownerId))];
  const owners = ownerIds.length ? await col.users.firestore.getAll(...ownerIds.map((id) => col.users.doc(id))) : [];
  const map = new Map(owners.map((o) => [o.id, o.data() as any]));
  res.json({
    bots: snap.docs.map((d) => {
      const b = d.data() as any;
      const s = manager.get(d.id);
      return { id: d.id, name: b.name, host: b.host, port: b.port, ownerId: b.ownerId, ownerEmail: map.get(b.ownerId)?.email ?? null, status: s?.status ?? 'offline', uptimeSec: s?.connectedAt ? Math.floor((Date.now() - s.connectedAt) / 1000) : 0, kicks: s?.kicks ?? 0, attempts: s?.attempts ?? 0 };
    }),
    activeSessions: manager.activeCount(),
  });
}));

router.post('/bots/:id/stop', requirePermission('bots.stop'), asyncHandler(async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().max(200).optional() }), req.body ?? {});
  const s = await col.bots.doc(req.params.id).get();
  if (!s.exists) throw new HttpError(404, 'Bot not found');
  await s.ref.update({ desiredRunning: false });
  await manager.stop(s.id, `Stopped by administrator${reason ? `: ${reason}` : ''}`);
  await audit(req.user!, 'bot.stop', { type: 'bot', id: s.id }, { owner: (s.data() as any).ownerId, reason: reason ?? null });
  res.json({ ok: true });
}));

// ---------- marketplace ----------
router.get('/features', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const status = req.query.status ? String(req.query.status) : null;
  const snap = status ? await col.features.where('status', '==', status).get() : await col.features.get();
  res.json({ features: snap.docs.map((d) => pubFeature(d.id, d.data())).sort((a, b) => b.updatedAt - a.updatedAt) });
}));

router.post('/features', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const u = req.user!;
  const body = parse(z.object({ ...featureInput, featured: z.boolean().default(false), visibility: z.enum(['public', 'hidden']).default('public') }), req.body);
  if (!(await col.categories.doc(body.category).get()).exists) throw new HttpError(400, 'Unknown category');
  try { body.defaultConfig = validateFeatureConfig(body.kind, body.defaultConfig); } catch (e: any) { throw new HttpError(400, `Invalid config – ${e.message}`); }
  const ref = col.features.doc();
  const t = now();
  await ref.create({ ...body, status: 'approved', builtIn: false, authorId: u.uid, authorName: u.doc.displayName, installCount: 0, createdAt: t, updatedAt: t });
  await audit(u, 'feature.publish', { type: 'feature', id: ref.id }, { name: body.name });
  res.status(201).json({ feature: pubFeature(ref.id, (await ref.get()).data()) });
}));

router.patch('/features/:id', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const s = await col.features.doc(req.params.id).get();
  if (!s.exists) throw new HttpError(404, 'Feature not found');
  const d = s.data() as any;
  const body = parse(z.object({ name: featureInput.name.optional(), description: featureInput.description.optional(), category: featureInput.category.optional(), version: featureInput.version.optional(), defaultConfig: featureInput.defaultConfig.optional(), compatibility: featureInput.compatibility.optional(), featured: z.boolean().optional(), visibility: z.enum(['public', 'hidden']).optional(), status: z.enum(['pending', 'approved', 'rejected']).optional() }), req.body);
  if (body.category && !(await col.categories.doc(body.category).get()).exists) throw new HttpError(400, 'Unknown category');
  if (body.defaultConfig) { try { body.defaultConfig = validateFeatureConfig(d.kind, body.defaultConfig); } catch (e: any) { throw new HttpError(400, `Invalid config – ${e.message}`); } }
  await s.ref.update({ ...body, updatedAt: now() });
  await audit(req.user!, 'feature.edit', { type: 'feature', id: s.id }, { fields: Object.keys(body) });
  res.json({ feature: pubFeature(s.id, (await s.ref.get()).data()) });
}));

router.post('/features/:id/review', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(300).optional() }), req.body);
  const s = await col.features.doc(req.params.id).get();
  if (!s.exists) throw new HttpError(404, 'Feature not found');
  await s.ref.update({ status: decision === 'approve' ? 'approved' : 'rejected', reviewNote: note ?? null, reviewedBy: req.user!.uid, updatedAt: now() });
  await audit(req.user!, `feature.${decision}`, { type: 'feature', id: s.id }, { note: note ?? null });
  res.json({ ok: true });
}));

router.delete('/features/:id', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const s = await col.features.doc(req.params.id).get();
  if (!s.exists) throw new HttpError(404, 'Feature not found');
  const inst = await col.installed.where('featureId', '==', s.id).get();
  const botIds = [...new Set(inst.docs.map((d) => (d.data() as any).botId))];
  await deleteByQuery(col.installed.where('featureId', '==', s.id));
  await s.ref.delete();
  await Promise.all(botIds.map((b) => manager.reloadFeatures(b)));
  await audit(req.user!, 'feature.delete', { type: 'feature', id: s.id }, { name: (s.data() as any).name, uninstalledFrom: inst.size });
  res.json({ ok: true });
}));

router.get('/categories', requirePermission('features.manage'), asyncHandler(async (_req, res) => {
  const s = await col.categories.get();
  res.json({ categories: s.docs.map((d) => ({ slug: d.id, ...(d.data() as any) })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) });
}));
router.post('/categories', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const b = parse(z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/), name: z.string().trim().min(2).max(40), order: z.number().int().min(0).max(999).default(50) }), req.body);
  await col.categories.doc(b.slug).set({ name: b.name, order: b.order });
  await audit(req.user!, 'category.save', { type: 'category', id: b.slug });
  res.json({ ok: true });
}));
router.delete('/categories/:slug', requirePermission('features.manage'), asyncHandler(async (req, res) => {
  const used = await col.features.where('category', '==', req.params.slug).limit(1).get();
  if (!used.empty) throw new HttpError(409, 'Category is in use by existing features');
  await col.categories.doc(req.params.slug).delete();
  await audit(req.user!, 'category.delete', { type: 'category', id: req.params.slug });
  res.json({ ok: true });
}));

// ---------- plans ----------
router.put('/plans/:id', requirePermission('plans.manage'), asyncHandler(async (req, res) => {
  const s = await col.plans.doc(req.params.id).get();
  if (!s.exists) throw new HttpError(404, 'Plan not found');
  const b = parse(z.object({
    name: z.string().trim().min(2).max(30), description: z.string().trim().max(200), priceMonthly: z.number().min(0).max(10000).nullable(),
    limits: z.object({ maxBots: z.number().int().min(0).max(1000), maxRunningBots: z.number().int().min(0).max(1000), maxInstalledFeatures: z.number().int().min(0).max(1000), maxCustomFeatures: z.number().int().min(0).max(1000) }),
    features: z.array(z.string().trim().min(1).max(80)).max(20), highlighted: z.boolean(), visible: z.boolean(),
  }), req.body);
  await s.ref.update(b);
  await audit(req.user!, 'plan.update', { type: 'plan', id: s.id }, { priceMonthly: b.priceMonthly });
  res.json({ ok: true });
}));

// ---------- announcements ----------
const annSchema = z.object({ title: z.string().trim().min(2).max(100), body: z.string().trim().min(2).max(1000), level: z.enum(['info', 'warning', 'critical']).default('info'), active: z.boolean().default(true), expiresAt: z.number().nullable().optional() });
router.get('/announcements', requirePermission('announcements.manage'), asyncHandler(async (_req, res) => {
  const s = await col.announcements.orderBy('createdAt', 'desc').limit(100).get();
  res.json({ announcements: s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) });
}));
router.post('/announcements', requirePermission('announcements.manage'), asyncHandler(async (req, res) => {
  const b = parse(annSchema, req.body);
  const ref = await col.announcements.add({ ...b, createdAt: now(), authorId: req.user!.uid });
  await audit(req.user!, 'announcement.create', { type: 'announcement', id: ref.id }, { title: b.title });
  res.status(201).json({ id: ref.id });
}));
router.patch('/announcements/:id', requirePermission('announcements.manage'), asyncHandler(async (req, res) => {
  const b = parse(annSchema.partial(), req.body);
  await col.announcements.doc(req.params.id).update(b);
  await audit(req.user!, 'announcement.update', { type: 'announcement', id: req.params.id });
  res.json({ ok: true });
}));
router.delete('/announcements/:id', requirePermission('announcements.manage'), asyncHandler(async (req, res) => {
  await col.announcements.doc(req.params.id).delete();
  await audit(req.user!, 'announcement.delete', { type: 'announcement', id: req.params.id });
  res.json({ ok: true });
}));

// ---------- tickets ----------
router.get('/tickets', requirePermission('tickets.manage'), asyncHandler(async (req, res) => {
  const status = req.query.status ? String(req.query.status) : null;
  const s = await col.tickets.orderBy('updatedAt', 'desc').limit(200).get();
  let list = s.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  if (status) list = list.filter((t) => t.status === status);
  res.json({ tickets: list });
}));
router.post('/tickets/:id/reply', requirePermission('tickets.manage'), asyncHandler(async (req, res) => {
  const { message } = parse(z.object({ message: z.string().trim().min(1).max(4000) }), req.body);
  const ref = col.tickets.doc(req.params.id);
  const s = await ref.get();
  if (!s.exists) throw new HttpError(404, 'Ticket not found');
  const t = s.data() as any;
  const at = now();
  await ref.update({ messages: [...t.messages, { from: 'staff', authorName: req.user!.doc.displayName, text: message, at }], status: 'pending', updatedAt: at, lastStaffReplyAt: at });
  await audit(req.user!, 'ticket.reply', { type: 'ticket', id: ref.id });
  res.json({ ok: true });
}));
router.patch('/tickets/:id', requirePermission('tickets.manage'), asyncHandler(async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['open', 'pending', 'closed']) }), req.body);
  await col.tickets.doc(req.params.id).update({ status, updatedAt: now() });
  await audit(req.user!, 'ticket.status', { type: 'ticket', id: req.params.id }, { status });
  res.json({ ok: true });
}));

// ---------- audit, system, config ----------
router.get('/audit', requirePermission('audit.view'), asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 300);
  const s = await col.auditLogs.orderBy('at', 'desc').limit(limit).get();
  res.json({ logs: s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) });
}));

router.get('/system', requirePermission('system.view'), asyncHandler(async (_req, res) => {
  const t0 = Date.now();
  let firestore: { ok: boolean; latencyMs: number | null; error?: string } = { ok: true, latencyMs: null };
  try { await col.config.doc('system').get(); firestore.latencyMs = Date.now() - t0; } catch (e: any) { firestore = { ok: false, latencyMs: null, error: e?.message }; }
  const m = process.memoryUsage();
  res.json({
    uptimeSec: Math.floor(process.uptime()), node: process.version, env: process.env.NODE_ENV ?? 'development',
    memory: { rssMb: Math.round(m.rss / 1048576), heapUsedMb: Math.round(m.heapUsed / 1048576) },
    sessions: { total: manager.all().length, active: manager.activeCount(), online: manager.all().filter((s) => s.status === 'online').length },
    socketClients: socketClientCount(), firestore,
  });
}));

router.get('/config', requirePermission('config.manage'), asyncHandler(async (_req, res) => res.json({ config: await getConfig() })));
router.put('/config', requirePermission('config.manage'), asyncHandler(async (req, res) => {
  const b = parse(z.object({ maintenanceMode: z.boolean(), maintenanceMessage: z.string().trim().min(3).max(300), registrationOpen: z.boolean(), globalMaxRunningBots: z.number().int().min(0).max(10000), defaultPlan: z.string().min(1) }).partial(), req.body);
  if (b.defaultPlan && !(await col.plans.doc(b.defaultPlan).get()).exists) throw new HttpError(400, 'Unknown plan');
  const cfg = await setConfig(b);
  await audit(req.user!, 'config.update', { type: 'config', id: 'system' }, b);
  res.json({ config: cfg });
}));

export default router;

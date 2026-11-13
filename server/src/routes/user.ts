import { z } from 'zod';
import { Router } from 'express';
import { adminAuth } from '../firebase-admin.js';
import { asyncHandler, HttpError, parse } from '../lib/errors.js';
import { col, effectiveLimits, getConfig, now } from '../lib/store.js';
import { permissionsFor } from '../lib/permissions.js';
import { requireAuth, maintenanceGuard } from '../middleware/auth.js';
import { notImplementedCheckout } from '../billing/provider.js';

export const publicRouter = Router();
export const meRouter = Router();
export const supportRouter = Router();
export const billingRouter = Router();

// ---------- public ----------
publicRouter.get('/plans', asyncHandler(async (_req, res) => {
  const snap = await col.plans.get();
  const plans = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter((p) => p.visible !== false).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  res.json({ plans });
}));

publicRouter.get('/status', asyncHandler(async (_req, res) => {
  const c = await getConfig();
  res.json({ maintenanceMode: c.maintenanceMode, maintenanceMessage: c.maintenanceMode ? c.maintenanceMessage : null, registrationOpen: c.registrationOpen });
}));

// ---------- me ----------
meRouter.use(requireAuth);

meRouter.get('/', asyncHandler(async (req, res) => {
  const u = req.user!;
  const [limits, planSnap] = await Promise.all([effectiveLimits(u.doc), col.plans.doc(u.doc.plan).get()]);
  const cfg = await getConfig();
  res.json({
    user: {
      uid: u.uid, email: u.email, displayName: u.doc.displayName, role: u.role, plan: u.doc.plan,
      planName: (planSnap.data() as any)?.name ?? u.doc.plan, status: u.doc.status, settings: u.doc.settings, createdAt: u.doc.createdAt,
    },
    permissions: permissionsFor(u.role),
    limits,
    maintenance: cfg.maintenanceMode ? { message: cfg.maintenanceMessage } : null,
  });
}));

meRouter.patch('/', maintenanceGuard, asyncHandler(async (req, res) => {
  const u = req.user!;
  const body = parse(z.object({ displayName: z.string().trim().min(1).max(40).optional(), settings: z.object({ emailNotifications: z.boolean() }).partial().optional() }), req.body);
  const patch: Record<string, unknown> = {};
  if (body.displayName) patch.displayName = body.displayName;
  if (body.settings) patch.settings = { ...u.doc.settings, ...body.settings };
  if (Object.keys(patch).length) {
    await col.users.doc(u.uid).update(patch);
    if (body.displayName) await adminAuth.updateUser(u.uid, { displayName: body.displayName });
  }
  res.json({ ok: true });
}));

meRouter.post('/notifications/read', asyncHandler(async (req, res) => {
  await col.users.doc(req.user!.uid).update({ notificationsReadAt: now() });
  res.json({ ok: true });
}));

// ---------- notifications + tickets ----------
supportRouter.use(requireAuth);

supportRouter.get('/notifications', asyncHandler(async (req, res) => {
  const u = req.user!;
  const readAt = u.doc.notificationsReadAt || 0;
  const [ann, tix] = await Promise.all([col.announcements.where('active', '==', true).get(), col.tickets.where('ownerId', '==', u.uid).get()]);
  const items: any[] = [];
  ann.docs.forEach((d) => {
    const a = d.data() as any;
    if (a.expiresAt && a.expiresAt < now()) return;
    items.push({ id: `a_${d.id}`, type: 'announcement', level: a.level, title: a.title, body: a.body, at: a.createdAt, unread: a.createdAt > readAt });
  });
  tix.docs.forEach((d) => {
    const t = d.data() as any;
    if (t.lastStaffReplyAt) items.push({ id: `t_${d.id}`, type: 'ticket', level: 'info', title: `Reply on: ${t.subject}`, body: 'Support replied to your ticket.', at: t.lastStaffReplyAt, unread: t.lastStaffReplyAt > readAt, ticketId: d.id });
  });
  items.sort((a, b) => b.at - a.at);
  res.json({ items: items.slice(0, 30), unread: items.filter((i) => i.unread).length });
}));

supportRouter.get('/tickets', asyncHandler(async (req, res) => {
  const s = await col.tickets.where('ownerId', '==', req.user!.uid).get();
  res.json({ tickets: s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).sort((a, b) => b.updatedAt - a.updatedAt) });
}));

supportRouter.post('/tickets', maintenanceGuard, asyncHandler(async (req, res) => {
  const u = req.user!;
  const body = parse(z.object({ subject: z.string().trim().min(3).max(120), message: z.string().trim().min(5).max(4000), priority: z.enum(['low', 'normal', 'high']).default('normal') }), req.body);
  const all = await col.tickets.where('ownerId', '==', u.uid).get();
  const open = all.docs.filter((d) => (d.data() as any).status !== 'closed');
  if (open.length >= 10) throw new HttpError(429, 'You have too many open tickets. Please wait for replies or close some.');
  const ref = col.tickets.doc();
  const t = now();
  await ref.create({ ownerId: u.uid, ownerEmail: u.email, ownerName: u.doc.displayName, subject: body.subject, priority: body.priority, status: 'open', messages: [{ from: 'user', authorName: u.doc.displayName, text: body.message, at: t }], createdAt: t, updatedAt: t, lastStaffReplyAt: 0 });
  res.status(201).json({ ticket: { id: ref.id, ...(await ref.get()).data() } });
}));

supportRouter.post('/tickets/:id/reply', maintenanceGuard, asyncHandler(async (req, res) => {
  const u = req.user!;
  const { message } = parse(z.object({ message: z.string().trim().min(1).max(4000) }), req.body);
  const ref = col.tickets.doc(req.params.id);
  const s = await ref.get();
  const t = s.data() as any;
  if (!s.exists || t.ownerId !== u.uid) throw new HttpError(404, 'Ticket not found');
  if (t.status === 'closed') throw new HttpError(409, 'This ticket is closed');
  if ((t.messages?.length ?? 0) >= 100) throw new HttpError(409, 'This ticket reached its message limit');
  const messages = [...t.messages, { from: 'user', authorName: u.doc.displayName, text: message, at: now() }];
  await ref.update({ messages, status: 'open', updatedAt: now() });
  res.json({ ticket: { id: ref.id, ...t, messages, status: 'open' } });
}));

supportRouter.post('/tickets/:id/close', asyncHandler(async (req, res) => {
  const ref = col.tickets.doc(req.params.id);
  const s = await ref.get();
  if (!s.exists || (s.data() as any).ownerId !== req.user!.uid) throw new HttpError(404, 'Ticket not found');
  await ref.update({ status: 'closed', updatedAt: now() });
  res.json({ ok: true });
}));

// ---------- billing (architecture only: no payment provider is connected) ----------
billingRouter.use(requireAuth);
billingRouter.post('/checkout', asyncHandler(async (req, res) => {
  const { plan } = parse(z.object({ plan: z.string().min(1) }), req.body);
  const p = await col.plans.doc(plan).get();
  if (!p.exists) throw new HttpError(404, 'Plan not found');
  const result = await notImplementedCheckout(req.user!, plan);
  res.status(result.status).json(result.body);
}));

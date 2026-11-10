import express, { Request, Response, NextFunction } from 'express';
import type { ActivityLog, CustomFeature, ManagedUser } from '../src/types.js';
import { ADMIN_EMAIL } from './authMiddleware.js';
import { globalSettings } from './settings.ts';

type Handler = (req: Request, res: Response, next: NextFunction) => any;

export interface AdminDeps {
  db: any;
  auth: any;
  botManager: any;
  featuresStore: Map<string, CustomFeature>;
  ah: (fn: Handler) => Handler;
  recordActivity: (uid: string, email: string, action: string, cat: ActivityLog['category'], details: string) => Promise<void>;
  getActivity: () => ActivityLog[];
  invalidateUserCache: (uid?: string) => void;
  deleteFeatureEverywhere: (f: CustomFeature) => Promise<void>;
  deleteProfileEverywhere: (id: string) => Promise<void>;
  setProfileStatus: (id: string, s: 'running' | 'stopped') => Promise<void>;
  disconnectUserSockets: (uid: string) => void;
}

const isPrimary = (email?: string) => !!email && email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
const clampInt = (v: any, min: number, max: number): number | undefined => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};
const csvCell = (v: any) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`; // also defuses CSV formula injection

/**
 * Admin user-management API, mounted at /api/admin/users (already behind verifyAuthToken + requireAdmin).
 *
 * Safety rules enforced here:
 *  - the primary admin (ADMIN_EMAIL) can never be demoted, suspended or deleted
 *  - nobody can demote/suspend/delete themselves
 *  - only the primary admin may modify other administrators
 */
export function createAdminRouter(d: AdminDeps) {
  const router = express.Router();

  async function loadUser(uid: string) {
    const snap = await d.db.collection('users').doc(uid).get();
    return snap.exists ? ({ uid, ...snap.data() } as Record<string, any>) : null;
  }

  /** Returns an error message if `req.user` may not perform a destructive/privileged action on `target`. */
  function guard(req: Request, target: Record<string, any>, opts: { self?: boolean } = {}): string | null {
    const actor = req.user!;
    if (isPrimary(target.email)) return 'The primary administrator account cannot be modified this way.';
    if (opts.self !== false && target.uid === actor.uid) return 'You cannot perform this action on your own account.';
    if (target.role === 'admin' && !actor.isPrimaryAdmin) return 'Only the primary administrator can modify other administrators.';
    return null;
  }

  async function counts() {
    const profiles = new Map<string, number>();
    try {
      const snap = await d.db.collection('botProfiles').select('userId').get();
      snap.forEach((doc: any) => { const u = doc.data().userId; profiles.set(u, (profiles.get(u) || 0) + 1); });
    } catch { /* ignore */ }
    const features = new Map<string, number>();
    for (const f of d.featuresStore.values()) features.set(f.userId, (features.get(f.userId) || 0) + 1);
    return { profiles, features };
  }

  async function authInfo(uids: string[]) {
    const info = new Map<string, any>();
    for (let i = 0; i < uids.length; i += 100) {
      try {
        const res = await d.auth.getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
        for (const u of res.users) info.set(u.uid, u);
      } catch { /* auth directory unavailable */ }
    }
    return info;
  }

  const toManaged = (u: Record<string, any>, c: Awaited<ReturnType<typeof counts>>, a?: any): ManagedUser => ({
    uid: u.uid,
    email: u.email || '',
    displayName: u.displayName || (u.email || '').split('@')[0],
    role: u.role === 'admin' || isPrimary(u.email) ? 'admin' : 'user',
    botLimit: Number.isFinite(u.botLimit) ? u.botLimit : globalSettings.defaultBotLimit,
    featureLimit: Number.isFinite(u.featureLimit) ? u.featureLimit : globalSettings.defaultFeatureLimit,
    isSuspended: !!u.isSuspended,
    suspendReason: u.suspendReason,
    isPrimaryAdmin: isPrimary(u.email),
    activeBotsCount: d.botManager.getUserActiveCount(u.uid),
    botProfilesCount: c.profiles.get(u.uid) || 0,
    featuresCount: c.features.get(u.uid) || 0,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    lastSignInAuth: a?.metadata?.lastSignInTime,
    emailVerified: a?.emailVerified,
    disabled: a?.disabled,
    providers: a?.providerData?.map((p: any) => p.providerId),
  });

  async function listAll(): Promise<ManagedUser[]> {
    const snap = await d.db.collection('users').limit(2000).get();
    const docs = snap.docs.map((x: any) => ({ uid: x.id, ...x.data() }));
    const [c, a] = await Promise.all([counts(), authInfo(docs.map((x: any) => x.uid))]);
    return docs.map((u: any) => toManaged(u, c, a.get(u.uid)));
  }

  // ---- list / search / export ------------------------------------------------
  router.get('/', d.ah(async (req, res) => {
    let users = await listAll();
    const q = String(req.query.search || '').trim().toLowerCase();
    if (q) users = users.filter((u) => u.email.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q));
    if (req.query.role === 'admin' || req.query.role === 'user') users = users.filter((u) => u.role === req.query.role);
    if (req.query.status === 'suspended') users = users.filter((u) => u.isSuspended);
    if (req.query.status === 'active') users = users.filter((u) => !u.isSuspended);
    users.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json(users);
  }));

  router.get('/export.csv', d.ah(async (_req, res) => {
    const users = await listAll();
    const header = ['uid', 'email', 'displayName', 'role', 'botLimit', 'featureLimit', 'suspended', 'activeBots', 'profiles', 'features', 'createdAt', 'lastLoginAt'];
    const rows = users.map((u) => [u.uid, u.email, u.displayName, u.role, u.botLimit, u.featureLimit, u.isSuspended, u.activeBotsCount, u.botProfilesCount, u.featuresCount, u.createdAt, u.lastLoginAt].map(csvCell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="minenode-users.csv"');
    res.send([header.join(','), ...rows].join('\n'));
  }));

  // ---- create ------------------------------------------------------------------
  router.post('/', d.ah(async (req, res) => {
    const { email, password, displayName } = req.body || {};
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'A valid email is required.' });
    if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (role === 'admin' && !req.user!.isPrimaryAdmin) return res.status(403).json({ error: 'Only the primary administrator can create administrators.' });
    const botLimit = clampInt(req.body?.botLimit, 0, 999) ?? globalSettings.defaultBotLimit;
    const featureLimit = clampInt(req.body?.featureLimit, 0, 999) ?? globalSettings.defaultFeatureLimit;

    let created;
    try {
      created = await d.auth.createUser({ email, password, displayName: typeof displayName === 'string' ? displayName.slice(0, 64) : undefined, emailVerified: !!req.body?.emailVerified });
    } catch (e: any) {
      return res.status(400).json({ error: e.message || 'Could not create user.' });
    }
    const now = new Date().toISOString();
    await d.db.collection('users').doc(created.uid).set({
      uid: created.uid, email, displayName: created.displayName || email.split('@')[0], role, botLimit, featureLimit,
      isSuspended: false, createdAt: now, updatedAt: now, createdBy: req.user!.uid,
    });
    d.recordActivity(req.user!.uid, req.user!.email, 'Create User', 'admin', `Created ${role} account ${email}`);
    res.json({ success: true, uid: created.uid });
  }));

  // ---- bulk (limits / suspend / unsuspend) -------------------------------------
  router.post('/bulk', d.ah(async (req, res) => {
    const { uids, action } = req.body || {};
    if (!Array.isArray(uids) || uids.length === 0 || uids.length > 200 || uids.some((u: any) => typeof u !== 'string')) return res.status(400).json({ error: 'uids must be a list of 1-200 user ids.' });
    if (!['suspend', 'unsuspend', 'set-limits'].includes(action)) return res.status(400).json({ error: 'Unsupported bulk action.' });
    const results: Array<{ uid: string; ok: boolean; error?: string }> = [];
    for (const uid of uids) {
      const target = await loadUser(uid);
      if (!target) { results.push({ uid, ok: false, error: 'Not found' }); continue; }
      const blocked = guard(req, target);
      if (blocked) { results.push({ uid, ok: false, error: blocked }); continue; }
      try {
        if (action === 'set-limits') {
          const patch: Record<string, any> = { updatedAt: new Date().toISOString() };
          const bl = clampInt(req.body.botLimit, 0, 999); const fl = clampInt(req.body.featureLimit, 0, 999);
          if (bl !== undefined) patch.botLimit = bl;
          if (fl !== undefined) patch.featureLimit = fl;
          await d.db.collection('users').doc(uid).update(patch);
          d.invalidateUserCache(uid);
        } else {
          await setSuspended(uid, target, action === 'suspend', req.body.reason);
        }
        results.push({ uid, ok: true });
      } catch (e: any) { results.push({ uid, ok: false, error: e.message }); }
    }
    d.recordActivity(req.user!.uid, req.user!.email, 'Bulk User Action', 'admin', `${action} on ${results.filter((r) => r.ok).length}/${uids.length} users`);
    res.json({ success: true, results });
  }));

  async function setSuspended(uid: string, target: Record<string, any>, suspended: boolean, reason?: string) {
    await d.db.collection('users').doc(uid).update({
      isSuspended: suspended,
      suspendReason: suspended ? String(reason || '').slice(0, 300) : '',
      suspendedAt: suspended ? new Date().toISOString() : '',
      updatedAt: new Date().toISOString(),
      ...(suspended ? { sessionsRevokedAt: Date.now() } : {}),
    });
    d.invalidateUserCache(uid);
    try {
      await d.auth.updateUser(uid, { disabled: suspended });
      if (suspended) await d.auth.revokeRefreshTokens(uid);
    } catch { /* user may exist only in Firestore */ }
    if (suspended) {
      for (const b of d.botManager.getAllActiveBots()) {
        if (b.userId === uid) { d.botManager.stopBot(b.profileId, 'User account suspended by admin', { silent: true }); await d.setProfileStatus(b.profileId, 'stopped'); }
      }
      d.disconnectUserSockets(uid);
    }
  }

  // ---- detail -------------------------------------------------------------------
  router.get('/:uid', d.ah(async (req, res) => {
    const u = await loadUser(req.params.uid);
    if (!u) return res.status(404).json({ error: 'User not found.' });
    const [c, a] = await Promise.all([counts(), authInfo([u.uid])]);
    const bots: any[] = [];
    try {
      const snap = await d.db.collection('botProfiles').where('userId', '==', u.uid).get();
      snap.forEach((x: any) => {
        const p = x.data();
        const live = d.botManager.getSession(x.id);
        bots.push({ id: x.id, name: p.name, serverHost: p.serverHost, serverPort: p.serverPort, status: live ? live.status : 'stopped' });
      });
    } catch { /* ignore */ }
    const features = Array.from(d.featuresStore.values()).filter((f) => f.userId === u.uid).map((f) => ({ id: f.id, name: f.name, version: f.version, status: f.status }));
    const recentActivity = d.getActivity().filter((l) => l.userId === u.uid).slice(0, 50);
    res.json({ ...toManaged(u, c, a.get(u.uid)), bots, features, recentActivity });
  }));

  // ---- update profile / role / limits --------------------------------------------
  router.patch('/:uid', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const patch: Record<string, any> = {};
    const { displayName, role } = req.body || {};

    if (req.body?.botLimit !== undefined || req.body?.featureLimit !== undefined || displayName !== undefined) {
      // Limits/name edits on other admins still follow the "only primary" rule, but self-edit of limits is harmless.
      const blocked = guard(req, target, { self: false });
      if (blocked && !(target.uid === req.user!.uid && !isPrimary(target.email))) return res.status(403).json({ error: blocked });
    }
    if (req.body?.botLimit !== undefined) {
      const v = clampInt(req.body.botLimit, 0, 999); if (v === undefined) return res.status(400).json({ error: 'botLimit must be an integer 0-999.' }); patch.botLimit = v;
    }
    if (req.body?.featureLimit !== undefined) {
      const v = clampInt(req.body.featureLimit, 0, 999); if (v === undefined) return res.status(400).json({ error: 'featureLimit must be an integer 0-999.' }); patch.featureLimit = v;
    }
    if (displayName !== undefined) {
      if (typeof displayName !== 'string' || displayName.trim().length < 1 || displayName.length > 64) return res.status(400).json({ error: 'Display name must be 1-64 characters.' });
      patch.displayName = displayName.trim();
    }
    if (role !== undefined) {
      if (role !== 'admin' && role !== 'user') return res.status(400).json({ error: 'role must be "admin" or "user".' });
      const blocked = guard(req, target);
      if (blocked) return res.status(403).json({ error: blocked });
      if (role === 'admin' && !req.user!.isPrimaryAdmin) return res.status(403).json({ error: 'Only the primary administrator can promote users to administrator.' });
      patch.role = role;
    }
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'Nothing to update.' });

    patch.updatedAt = new Date().toISOString();
    await d.db.collection('users').doc(target.uid).update(patch);
    d.invalidateUserCache(target.uid);
    if (patch.displayName) { try { await d.auth.updateUser(target.uid, { displayName: patch.displayName }); } catch { /* ignore */ } }
    d.recordActivity(req.user!.uid, req.user!.email, 'Update User', 'admin', `Updated ${target.email}: ${JSON.stringify({ ...patch, updatedAt: undefined })}`);
    res.json({ success: true });
  }));

  // ---- suspend / reactivate ---------------------------------------------------------
  router.post('/:uid/suspend', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const blocked = guard(req, target);
    if (blocked) return res.status(403).json({ error: blocked });
    const suspended = req.body?.suspended !== false;
    await setSuspended(target.uid, target, suspended, req.body?.reason);
    d.recordActivity(req.user!.uid, req.user!.email, suspended ? 'Suspend User' : 'Reactivate User', 'admin', `${target.email}${suspended && req.body?.reason ? ` – ${String(req.body.reason).slice(0, 200)}` : ''}`);
    res.json({ success: true });
  }));

  // ---- sessions / password / email --------------------------------------------------
  router.post('/:uid/revoke-sessions', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const blocked = guard(req, target, { self: false });
    if (blocked && target.uid !== req.user!.uid) return res.status(403).json({ error: blocked });
    await d.db.collection('users').doc(target.uid).update({ sessionsRevokedAt: Date.now() });
    d.invalidateUserCache(target.uid);
    try { await d.auth.revokeRefreshTokens(target.uid); } catch { /* ignore */ }
    d.disconnectUserSockets(target.uid);
    d.recordActivity(req.user!.uid, req.user!.email, 'Revoke Sessions', 'admin', `Signed ${target.email} out of all devices`);
    res.json({ success: true });
  }));

  router.post('/:uid/reset-password', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const blocked = guard(req, target, { self: false });
    if (blocked && target.uid !== req.user!.uid) return res.status(403).json({ error: blocked });
    try {
      const link = await d.auth.generatePasswordResetLink(target.email);
      d.recordActivity(req.user!.uid, req.user!.email, 'Password Reset Link', 'admin', `Generated reset link for ${target.email}`);
      res.json({ success: true, link });
    } catch (e: any) {
      res.status(400).json({ error: e.message || 'Could not generate a reset link (is this a password account?).' });
    }
  }));

  router.post('/:uid/verify-email', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const blocked = guard(req, target, { self: false });
    if (blocked && target.uid !== req.user!.uid) return res.status(403).json({ error: blocked });
    await d.auth.updateUser(target.uid, { emailVerified: true });
    d.recordActivity(req.user!.uid, req.user!.email, 'Verify Email', 'admin', `Marked ${target.email} as verified`);
    res.json({ success: true });
  }));

  // ---- stop all bots of a user ---------------------------------------------------------
  router.post('/:uid/stop-bots', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    let stopped = 0;
    for (const b of d.botManager.getAllActiveBots()) {
      if (b.userId === target.uid) { d.botManager.stopBot(b.profileId, 'Stopped by administrator', { silent: true }); await d.setProfileStatus(b.profileId, 'stopped'); stopped++; }
    }
    d.recordActivity(req.user!.uid, req.user!.email, 'Stop User Bots', 'admin', `Stopped ${stopped} bot(s) of ${target.email}`);
    res.json({ success: true, stopped });
  }));

  // ---- delete ---------------------------------------------------------------------------
  router.delete('/:uid', d.ah(async (req, res) => {
    const target = await loadUser(req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const blocked = guard(req, target);
    if (blocked) return res.status(403).json({ error: blocked });
    if (String(req.body?.confirmEmail || '').toLowerCase() !== String(target.email).toLowerCase()) {
      return res.status(400).json({ error: 'Type the user\'s email address in "confirmEmail" to confirm deletion.' });
    }

    for (const b of d.botManager.getAllActiveBots()) if (b.userId === target.uid) d.botManager.stopBot(b.profileId, 'Account deleted', { silent: true });
    const profiles = await d.db.collection('botProfiles').where('userId', '==', target.uid).get();
    for (const p of profiles.docs) await d.deleteProfileEverywhere(p.id);
    for (const f of Array.from(d.featuresStore.values())) if (f.userId === target.uid) await d.deleteFeatureEverywhere(f);
    await d.db.collection('users').doc(target.uid).delete();
    try { await d.auth.deleteUser(target.uid); } catch { /* already gone */ }
    d.invalidateUserCache(target.uid);
    d.disconnectUserSockets(target.uid);
    d.recordActivity(req.user!.uid, req.user!.email, 'Delete User', 'admin', `Deleted account ${target.email} (${profiles.size} profiles removed)`);
    res.json({ success: true });
  }));

  return router;
}

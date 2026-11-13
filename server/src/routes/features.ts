import { z } from 'zod';
import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { asyncHandler, HttpError, parse } from '../lib/errors.js';
import { col, effectiveLimits, now } from '../lib/store.js';
import { requireAuth, maintenanceGuard } from '../middleware/auth.js';
import { FEATURE_KINDS, featureConfigSchemas, featureKindInfo, validateFeatureConfig } from '../bots/features.js';
import { manager } from '../bots/manager.js';

export const featuresRouter = Router();
export const installedRouter = Router();
featuresRouter.use(requireAuth, maintenanceGuard);
installedRouter.use(requireAuth, maintenanceGuard);

export function pubFeature(id: string, d: any) {
  return {
    id, name: d.name, description: d.description, category: d.category, kind: d.kind, version: d.version,
    defaultConfig: d.defaultConfig, compatibility: d.compatibility, status: d.status, visibility: d.visibility,
    featured: !!d.featured, builtIn: !!d.builtIn, authorId: d.authorId, authorName: d.authorName,
    installCount: d.installCount ?? 0, reviewNote: d.reviewNote ?? null, createdAt: d.createdAt, updatedAt: d.updatedAt,
  };
}

export const featureInput = {
  name: z.string().trim().min(2).max(48),
  description: z.string().trim().min(10).max(500),
  category: z.string().trim().min(1).max(40),
  kind: z.enum(FEATURE_KINDS as [string, ...string[]]),
  version: z.string().trim().regex(/^\d+\.\d+\.\d+$/, 'Use semantic version like 1.0.0').default('1.0.0'),
  defaultConfig: z.record(z.any()),
  compatibility: z.object({ mcVersions: z.union([z.literal('all'), z.array(z.string().max(12)).max(30)]) }).default({ mcVersions: 'all' }),
};

async function assertCategory(slug: string) {
  const s = await col.categories.doc(slug).get();
  if (!s.exists) throw new HttpError(400, 'Unknown category');
}

featuresRouter.get('/meta', asyncHandler(async (_req, res) => {
  const cats = await col.categories.get();
  res.json({
    categories: cats.docs.map((d) => ({ slug: d.id, ...(d.data() as any) })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    kinds: FEATURE_KINDS.map((k) => ({ kind: k, ...featureKindInfo[k] })),
  });
}));

featuresRouter.get('/', asyncHandler(async (req, res) => {
  const q = String(req.query.q ?? '').toLowerCase().trim();
  const category = String(req.query.category ?? '');
  const sort = String(req.query.sort ?? 'popular');
  const snap = await col.features.where('status', '==', 'approved').get();
  let list = snap.docs.map((d) => pubFeature(d.id, d.data())).filter((f) => f.visibility !== 'hidden');
  if (category) list = list.filter((f) => f.category === category);
  if (q) list = list.filter((f) => `${f.name} ${f.description} ${f.authorName}`.toLowerCase().includes(q));
  list.sort((a, b) => (sort === 'new' ? b.createdAt - a.createdAt : sort === 'name' ? a.name.localeCompare(b.name) : (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || b.installCount - a.installCount));
  res.json({ features: list });
}));

featuresRouter.get('/mine', asyncHandler(async (req, res) => {
  const snap = await col.features.where('authorId', '==', req.user!.uid).get();
  res.json({ features: snap.docs.map((d) => pubFeature(d.id, d.data())).sort((a, b) => b.createdAt - a.createdAt) });
}));

featuresRouter.get('/:id', asyncHandler(async (req, res) => {
  const s = await col.features.doc(req.params.id).get();
  const d = s.data() as any;
  if (!s.exists || (d.status !== 'approved' && d.authorId !== req.user!.uid)) throw new HttpError(404, 'Feature not found');
  res.json({ feature: pubFeature(s.id, d) });
}));

/** Users submit declarative features. They start as "pending" and are only publicly listed after approval. */
featuresRouter.post('/', asyncHandler(async (req, res) => {
  const user = req.user!;
  const body = parse(z.object(featureInput), req.body);
  await assertCategory(body.category);
  try { body.defaultConfig = validateFeatureConfig(body.kind, body.defaultConfig); } catch (e: any) { throw new HttpError(400, `Invalid config – ${e.message}`); }
  const limits = await effectiveLimits(user.doc);
  const mine = await col.features.where('authorId', '==', user.uid).get();
  if (mine.docs.filter((d) => (d.data() as any).status !== 'rejected').length >= limits.maxCustomFeatures)
    throw new HttpError(403, `Your plan allows ${limits.maxCustomFeatures} custom feature(s).`, { code: 'PLAN_LIMIT' });
  const ref = col.features.doc();
  const t = now();
  await ref.create({ ...body, status: 'pending', visibility: 'public', featured: false, builtIn: false, authorId: user.uid, authorName: user.doc.displayName, installCount: 0, createdAt: t, updatedAt: t });
  res.status(201).json({ feature: pubFeature(ref.id, (await ref.get()).data()) });
}));

featuresRouter.delete('/:id', asyncHandler(async (req, res) => {
  const s = await col.features.doc(req.params.id).get();
  const d = s.data() as any;
  if (!s.exists || d.authorId !== req.user!.uid || d.builtIn) throw new HttpError(404, 'Feature not found');
  if (d.status === 'approved') throw new HttpError(409, 'Approved features can only be removed by an administrator. Contact support.');
  const inst = await col.installed.where('featureId', '==', s.id).get();
  await Promise.all(inst.docs.map((x) => x.ref.delete()));
  await s.ref.delete();
  await Promise.all(inst.docs.map((x) => manager.reloadFeatures((x.data() as any).botId)));
  res.json({ ok: true });
}));

// ---------- installed features ----------
function pubInstalled(id: string, d: any, f?: any) {
  return { id, botId: d.botId, featureId: d.featureId, enabled: d.enabled, config: d.config, installedAt: d.installedAt, updatedAt: d.updatedAt, feature: f ? pubFeature(f.id, f.data()) : null };
}

installedRouter.get('/', asyncHandler(async (req, res) => {
  let q: FirebaseFirestore.Query = col.installed.where('ownerId', '==', req.user!.uid);
  if (req.query.botId) q = q.where('botId', '==', String(req.query.botId));
  const snap = await q.get();
  const feats = snap.empty ? [] : await col.features.firestore.getAll(...snap.docs.map((d) => col.features.doc((d.data() as any).featureId)));
  res.json({
    installed: snap.docs.map((d, i) => pubInstalled(d.id, d.data(), feats[i]?.exists ? feats[i] : undefined)).sort((a, b) => b.installedAt - a.installedAt),
  });
}));

installedRouter.post('/', asyncHandler(async (req, res) => {
  const user = req.user!;
  const { botId, featureId, config } = parse(z.object({ botId: z.string().min(1), featureId: z.string().min(1), config: z.record(z.any()).optional() }), req.body);
  const bot = await col.bots.doc(botId).get();
  if (!bot.exists || (bot.data() as any).ownerId !== user.uid) throw new HttpError(404, 'Bot not found');
  const fs = await col.features.doc(featureId).get();
  const f = fs.data() as any;
  if (!fs.exists || (f.status !== 'approved' && f.authorId !== user.uid)) throw new HttpError(404, 'Feature not found');
  if (f.visibility === 'hidden' && f.authorId !== user.uid) throw new HttpError(404, 'Feature not found');

  const limits = await effectiveLimits(user.doc);
  const mine = await col.installed.where('ownerId', '==', user.uid).get();
  if (mine.size >= limits.maxInstalledFeatures) throw new HttpError(403, `Your plan allows ${limits.maxInstalledFeatures} installed feature(s).`, { code: 'PLAN_LIMIT' });

  let cfg: any;
  try { cfg = validateFeatureConfig(f.kind, config ?? f.defaultConfig); } catch (e: any) { throw new HttpError(400, `Invalid config – ${e.message}`); }

  const id = `${botId}_${featureId}`; // stable ID → no duplicates
  const ref = col.installed.doc(id);
  const t = now();
  try {
    await ref.create({ ownerId: user.uid, botId, featureId, enabled: true, config: cfg, installedAt: t, updatedAt: t });
  } catch {
    throw new HttpError(409, 'This feature is already installed on that bot');
  }
  await col.features.doc(featureId).update({ installCount: FieldValue.increment(1) });
  await manager.reloadFeatures(botId);

  const warnings: string[] = [];
  const bv = (bot.data() as any).version;
  if (f.compatibility?.mcVersions !== 'all' && bv !== 'auto' && !f.compatibility.mcVersions.some((v: string) => bv.startsWith(v)))
    warnings.push(`This feature lists compatibility with ${f.compatibility.mcVersions.join(', ')}; your bot uses ${bv}.`);
  res.status(201).json({ installed: pubInstalled(id, (await ref.get()).data(), fs), warnings });
}));

async function ownedInstall(uid: string, id: string) {
  const s = await col.installed.doc(id).get();
  if (!s.exists || (s.data() as any).ownerId !== uid) throw new HttpError(404, 'Installed feature not found');
  return s;
}

installedRouter.patch('/:id', asyncHandler(async (req, res) => {
  const s = await ownedInstall(req.user!.uid, req.params.id);
  const d = s.data() as any;
  const body = parse(z.object({ enabled: z.boolean().optional(), config: z.record(z.any()).optional() }), req.body);
  const patch: any = { updatedAt: now() };
  if (body.enabled !== undefined) patch.enabled = body.enabled;
  if (body.config) {
    const f = (await col.features.doc(d.featureId).get()).data() as any;
    try { patch.config = validateFeatureConfig(f.kind, body.config); } catch (e: any) { throw new HttpError(400, `Invalid config – ${e.message}`); }
  }
  await s.ref.update(patch);
  await manager.reloadFeatures(d.botId);
  const f = await col.features.doc(d.featureId).get();
  res.json({ installed: pubInstalled(s.id, { ...d, ...patch }, f) });
}));

installedRouter.delete('/:id', asyncHandler(async (req, res) => {
  const s = await ownedInstall(req.user!.uid, req.params.id);
  const d = s.data() as any;
  await s.ref.delete();
  await col.features.doc(d.featureId).update({ installCount: FieldValue.increment(-1) }).catch(() => undefined);
  await manager.reloadFeatures(d.botId);
  res.json({ ok: true });
}));

export { featureConfigSchemas };

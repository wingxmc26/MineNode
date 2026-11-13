import { db } from '../firebase-admin.js';
import type { Role } from './permissions.js';

export const now = () => Date.now();

export const col = {
  users: db.collection('users'),
  bots: db.collection('bots'),
  botSecrets: db.collection('botSecrets'),
  botLogs: db.collection('botLogs'),
  features: db.collection('features'),
  installed: db.collection('installedFeatures'),
  categories: db.collection('categories'),
  plans: db.collection('plans'),
  announcements: db.collection('announcements'),
  tickets: db.collection('tickets'),
  auditLogs: db.collection('auditLogs'),
  config: db.collection('config'),
};

export interface Limits {
  maxBots: number;
  maxRunningBots: number;
  maxInstalledFeatures: number;
  maxCustomFeatures: number;
}

export interface UserDoc {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  plan: string;
  status: 'active' | 'suspended' | 'banned';
  statusReason?: string;
  limits: Partial<Limits>;
  settings: { emailNotifications: boolean };
  createdAt: number;
  lastSeenAt: number;
  notificationsReadAt: number;
}

export interface SystemConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationOpen: boolean;
  globalMaxRunningBots: number;
  defaultPlan: string;
}

export const DEFAULT_CONFIG: SystemConfig = {
  maintenanceMode: false,
  maintenanceMessage: 'MineNode is undergoing scheduled maintenance. Please check back shortly.',
  registrationOpen: true,
  globalMaxRunningBots: 200,
  defaultPlan: 'free',
};

let cfgCache: { at: number; value: SystemConfig } | null = null;

export async function getConfig(): Promise<SystemConfig> {
  if (cfgCache && now() - cfgCache.at < 10_000) return cfgCache.value;
  const snap = await col.config.doc('system').get();
  const value = { ...DEFAULT_CONFIG, ...(snap.exists ? (snap.data() as Partial<SystemConfig>) : {}) };
  cfgCache = { at: now(), value };
  return value;
}

export async function setConfig(patch: Partial<SystemConfig>): Promise<SystemConfig> {
  await col.config.doc('system').set(patch, { merge: true });
  cfgCache = null;
  return getConfig();
}

export async function getPlan(id: string) {
  const s = await col.plans.doc(id).get();
  return s.exists ? { id: s.id, ...(s.data() as Record<string, any>) } : null;
}

export async function effectiveLimits(user: Pick<UserDoc, 'plan' | 'limits'>): Promise<Limits> {
  const plan = await getPlan(user.plan);
  const base: Limits = { maxBots: 1, maxRunningBots: 1, maxInstalledFeatures: 3, maxCustomFeatures: 1, ...(plan?.limits ?? {}) };
  return { ...base, ...(user.limits ?? {}) };
}

/** Enabled installed features of a bot joined with their feature definition. */
export async function loadBotFeatures(botId: string) {
  const inst = await col.installed.where('botId', '==', botId).get();
  const rows = inst.docs.map((d) => d.data() as any).filter((r) => r.enabled);
  if (!rows.length) return [];
  const refs = rows.map((r) => col.features.doc(r.featureId));
  const feats = await db.getAll(...refs);
  const out: { featureId: string; kind: string; config: any }[] = [];
  rows.forEach((r, i) => {
    const f = feats[i];
    if (f.exists) out.push({ featureId: r.featureId, kind: (f.data() as any).kind, config: r.config });
  });
  return out;
}

export async function deleteByQuery(q: FirebaseFirestore.Query): Promise<number> {
  let total = 0;
  for (;;) {
    const snap = await q.limit(400).get();
    if (snap.empty) return total;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    total += snap.size;
    if (snap.size < 400) return total;
  }
}

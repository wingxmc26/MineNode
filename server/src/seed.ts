import { col, now } from './lib/store.js';
import { logger } from './lib/logger.js';

const PLANS = [
  { id: 'free', order: 1, name: 'Free', description: 'Try MineNode with one bot.', priceMonthly: 0, limits: { maxBots: 1, maxRunningBots: 1, maxInstalledFeatures: 3, maxCustomFeatures: 1 }, features: ['1 bot profile', '1 running bot', 'All core automation', '3 marketplace features', 'Community support'], highlighted: false, visible: true },
  { id: 'premium', order: 2, name: 'Premium', description: 'For small communities and AFK farms.', priceMonthly: 5, limits: { maxBots: 3, maxRunningBots: 3, maxInstalledFeatures: 10, maxCustomFeatures: 5 }, features: ['3 bot profiles', '3 running bots', 'All core automation', '10 marketplace features', 'Automatic log upload', 'Priority support'], highlighted: true, visible: true },
  { id: 'pro', order: 3, name: 'Pro', description: 'For networks running many bots.', priceMonthly: 15, limits: { maxBots: 10, maxRunningBots: 10, maxInstalledFeatures: 50, maxCustomFeatures: 20 }, features: ['10 bot profiles', '10 running bots', 'All core automation', '50 marketplace features', 'Automatic log upload', 'Priority support'], highlighted: false, visible: true },
  { id: 'custom', order: 4, name: 'Custom', description: 'Tailored limits and support for your network.', priceMonthly: null, limits: { maxBots: 50, maxRunningBots: 50, maxInstalledFeatures: 200, maxCustomFeatures: 100 }, features: ['Custom bot and resource limits', 'Dedicated onboarding', 'Direct support channel'], highlighted: false, visible: true },
];

const CATEGORIES = [
  { slug: 'chat', name: 'Chat & Social', order: 1 },
  { slug: 'utility', name: 'Utility', order: 2 },
  { slug: 'automation', name: 'Automation', order: 3 },
];

const FEATURES = [
  { id: 'builtin-chat-responder', name: 'Chat Responder', description: 'Reply automatically when chat messages contain a phrase you choose, with a per-rule cooldown.', category: 'chat', kind: 'chat-responder', defaultConfig: { rules: [{ match: '!ping', reply: 'pong!', caseSensitive: false }], cooldownSec: 5 }, featured: true },
  { id: 'builtin-join-greeter', name: 'Join Greeter', description: 'Welcome players when they join the server. Use {player} in the message to insert their name.', category: 'chat', kind: 'join-greeter', defaultConfig: { message: 'Welcome, {player}!', cooldownSec: 60 }, featured: true },
  { id: 'builtin-scheduled-message', name: 'Scheduled Message', description: 'Send a chat message or command on a fixed interval (minimum 30 seconds), e.g. server advertising or /daily rewards.', category: 'automation', kind: 'interval-message', defaultConfig: { message: 'Visit our website!', everySec: 600 }, featured: false },
  { id: 'builtin-spawn-commands', name: 'Spawn Commands', description: 'Run up to five commands shortly after the bot spawns, such as /server survival or /afk.', category: 'utility', kind: 'spawn-command', defaultConfig: { commands: ['/home'], delaySec: 5 }, featured: false },
];

/** Idempotent: only creates documents that do not exist, so admin edits are never overwritten. */
export async function ensureSeed() {
  const t = now();
  const writes: Promise<unknown>[] = [];
  for (const { id, ...p } of PLANS) {
    writes.push(col.plans.doc(id).create(p).catch((e) => { if (e.code !== 6) throw e; }));
  }
  for (const { slug, ...c } of CATEGORIES) {
    writes.push(col.categories.doc(slug).create(c).catch((e) => { if (e.code !== 6) throw e; }));
  }
  for (const { id, ...f } of FEATURES) {
    writes.push(
      col.features.doc(id).create({ ...f, version: '1.0.0', compatibility: { mcVersions: 'all' }, status: 'approved', visibility: 'public', builtIn: true, authorId: 'system', authorName: 'MineNode', installCount: 0, createdAt: t, updatedAt: t }).catch((e) => { if (e.code !== 6) throw e; }),
    );
  }
  await Promise.all(writes);
  logger.info('seed ensured');
}

/** After a restart nothing is actually running, so reset stale statuses. */
export async function resetStaleStatuses() {
  const snap = await col.bots.where('status', '!=', 'offline').get();
  await Promise.all(snap.docs.map((d) => d.ref.update({ status: 'offline' })));
  if (snap.size) logger.info('reset stale bot statuses', { count: snap.size });
}

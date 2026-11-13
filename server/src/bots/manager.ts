import { BotSession, type BotProfile, type SessionDeps } from './session.js';
import { col, now, loadBotFeatures } from '../lib/store.js';
import { storageBucket } from '../firebase-admin.js';
import { logger } from '../lib/logger.js';

type Emit = (room: string, event: string, payload: unknown) => void;
const LOG_TTL_MS = 30 * 24 * 3600 * 1000;

class BotManager {
  private sessions = new Map<string, BotSession>();
  private emitFn: Emit = () => undefined;
  private logBudget = new Map<string, { windowStart: number; count: number }>();

  setEmitter(fn: Emit) { this.emitFn = fn; }

  private deps: SessionDeps = {
    emit: (room, ev, payload) => this.emitFn(room, ev, payload),
    onStatus: (s) => {
      const patch: Record<string, unknown> = { status: s.status, statusAt: now() };
      if (s.status === 'online') patch.lastOnlineAt = now();
      if (s.lastError && (s.status === 'error' || s.status === 'reconnecting')) patch.lastError = s.lastError;
      col.bots.doc(s.id).update(patch).catch((e) => logger.warn('bot status persist failed', { botId: s.id, error: e?.message }));
    },
    persistLog: (s, level, message) => {
      // Max 20 persisted events/minute per bot so a flapping bot cannot flood Firestore.
      const b = this.logBudget.get(s.id) ?? { windowStart: now(), count: 0 };
      if (now() - b.windowStart > 60_000) { b.windowStart = now(); b.count = 0; }
      if (b.count++ >= 20) return;
      this.logBudget.set(s.id, b);
      col.botLogs
        .add({ ownerId: s.ownerId, botId: s.id, level, message: message.slice(0, 500), at: now(), expireAt: new Date(now() + LOG_TTL_MS) })
        .catch((e) => logger.warn('bot log persist failed', { error: e?.message }));
    },
    uploadLog: async (s, text) => {
      const bucket = storageBucket();
      if (!bucket) return; // only when storage is configured
      const path = `logs/${s.ownerId}/${s.id}/${new Date().toISOString().replace(/[:.]/g, '-')}.log`;
      await bucket.file(path).save(text, { contentType: 'text/plain' });
      await col.bots.doc(s.id).update({ lastLogUpload: { path, at: now() } });
      s.log('info', `Session log uploaded to storage (${path})`);
    },
  };

  get(id: string) { return this.sessions.get(id); }
  isActive(id: string) { return !!this.sessions.get(id)?.active; }
  statusOf(id: string) { return this.sessions.get(id)?.status ?? 'offline'; }
  all() { return [...this.sessions.values()]; }
  activeCount() { return this.all().filter((s) => s.active).length; }
  activeCountFor(ownerId: string) { return this.all().filter((s) => s.active && s.ownerId === ownerId).length; }

  async start(profile: BotProfile) {
    const existing = this.sessions.get(profile.id);
    if (existing?.active) return existing;
    existing?.dispose();
    const [secretSnap, features] = await Promise.all([col.botSecrets.doc(profile.id).get(), loadBotFeatures(profile.id)]);
    const secrets = (secretSnap.data() ?? {}) as { authmePassword?: string };
    const session = new BotSession(profile, this.deps, secrets, features);
    this.sessions.set(profile.id, session);
    session.start();
    return session;
  }

  async stop(id: string, reason = 'Stopped by user') {
    const s = this.sessions.get(id);
    if (s) await s.stop(reason);
  }

  async restart(profile: BotProfile) {
    await this.stop(profile.id, 'Restarting bot');
    return this.start(profile);
  }

  async stopAllForOwner(ownerId: string, reason: string) {
    await Promise.all(this.all().filter((s) => s.ownerId === ownerId && s.active).map((s) => s.stop(reason)));
  }

  /** Fully removes a session (used on profile deletion). */
  async remove(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    await s.stop('Bot profile deleted');
    s.dispose();
    this.sessions.delete(id);
    this.logBudget.delete(id);
  }

  updateProfile(profile: BotProfile, secrets?: { authmePassword?: string }) {
    this.sessions.get(profile.id)?.updateProfile(profile, secrets);
  }

  async reloadFeatures(botId: string) {
    const s = this.sessions.get(botId);
    if (!s) return;
    s.reloadFeatures(await loadBotFeatures(botId));
  }

  async say(id: string, text: string) {
    const s = this.sessions.get(id);
    if (!s) throw new Error('Bot is not running');
    await s.say(text, 'user');
  }

  snapshot(id: string) { return this.sessions.get(id)?.snapshot() ?? null; }

  /** Graceful shutdown: stop every bot but keep `desiredRunning` so they resume after redeploy. */
  async shutdown() {
    await Promise.allSettled(this.all().map((s) => s.stop('Server shutting down')));
    this.all().forEach((s) => s.dispose());
  }
}

export const manager = new BotManager();

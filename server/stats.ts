import type { BotStatsSummary } from '../src/types.js';

/**
 * Availability tracking for bots.
 *
 * A "session" is one continuous period during which the bot was logged in to the Minecraft server. We store
 * the last two weeks of sessions per bot (a few KB) and derive everything the dashboard shows from them:
 * counters, a 24h ribbon (48 slots of 30 minutes), an availability percentage and 7 daily bars.
 */

export interface StatSession {
  /** Start, epoch ms. */
  s: number;
  /** End, epoch ms. null while the session is still open. */
  e: number | null;
}

export interface BotStats {
  profileId: string;
  userId: string;
  sessions: number;
  kicks: number;
  errors: number;
  reconnects: number;
  /** Seconds online across closed sessions. */
  totalUptimeSec: number;
  lastOnlineAt?: number;
  lastOfflineAt?: number;
  /** Oldest first. */
  history: StatSession[];
  /** Last time this document was changed or heart-beaten. Used to close sessions left open by a crash. */
  updatedAt: number;
}

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const RIBBON_CELLS = 48;
export const KEEP_HISTORY_MS = 14 * DAY;
export const MAX_HISTORY = 300;

export function emptyStats(profileId: string, userId: string, now = Date.now()): BotStats {
  return { profileId, userId, sessions: 0, kicks: 0, errors: 0, reconnects: 0, totalUptimeSec: 0, history: [], updatedAt: now };
}

const openOf = (st: BotStats): StatSession | undefined => {
  const last = st.history[st.history.length - 1];
  return last && last.e === null ? last : undefined;
};

export function prune(st: BotStats, now: number) {
  st.history = st.history.filter((h) => (h.e ?? now) >= now - KEEP_HISTORY_MS).slice(-MAX_HISTORY);
}

/** The bot logged in. Idempotent: a second call while a session is open changes nothing. */
export function openSession(st: BotStats, now: number, opts: { reconnect?: boolean } = {}) {
  if (openOf(st)) return;
  st.history.push({ s: now, e: null });
  st.sessions++;
  if (opts.reconnect) st.reconnects++;
  st.lastOnlineAt = now;
  st.updatedAt = now;
  prune(st, now);
}

/** The connection ended (for any reason). Idempotent. */
export function closeSession(st: BotStats, now: number) {
  const open = openOf(st);
  if (!open) return;
  open.e = Math.max(open.s, now);
  st.totalUptimeSec += Math.round((open.e - open.s) / 1000);
  st.lastOfflineAt = open.e;
  st.updatedAt = now;
}

export function recordKick(st: BotStats, now: number) {
  st.kicks++;
  st.updatedAt = now;
}

export function recordError(st: BotStats, now: number) {
  st.errors++;
  st.updatedAt = now;
}

/**
 * After a restart of the whole server, sessions that were open can't still be running in this process.
 * End them at the last time the document was written (heartbeat), never later than `now`.
 */
export function closeStaleSessions(st: BotStats, now: number) {
  const open = openOf(st);
  if (!open) return;
  const end = Math.min(now, Math.max(open.s, st.updatedAt || open.s));
  open.e = end;
  st.totalUptimeSec += Math.round((end - open.s) / 1000);
  st.lastOfflineAt = end;
}

/** Milliseconds of overlap between the sessions and [from, to). */
function onlineMs(history: StatSession[], from: number, to: number, now: number): number {
  let total = 0;
  for (const h of history) {
    const s = Math.max(h.s, from);
    const e = Math.min(h.e ?? now, to);
    if (e > s) total += e - s;
  }
  return total;
}

/**
 * 48 slots for the last 24h. Each is the share (0..1) of that 30-minute slot the bot was online,
 * or null for time before we started observing this bot.
 */
export function buildRibbon(history: StatSession[], now: number, cells = RIBBON_CELLS, windowMs = DAY) {
  const first = history.length ? history[0].s : null;
  const cellMs = windowMs / cells;
  const start = now - windowMs;
  const out: Array<number | null> = [];
  for (let i = 0; i < cells; i++) {
    const from = start + i * cellMs;
    const to = from + cellMs;
    if (first === null || to <= first) out.push(null);
    else {
      const observedFrom = Math.max(from, first);
      const observed = to - observedFrom;
      out.push(Math.min(1, onlineMs(history, observedFrom, to, now) / observed));
    }
  }
  const observedStart = first === null ? null : Math.max(start, first);
  const availability = observedStart === null || now - observedStart < 60_000
    ? null
    : Math.min(1, onlineMs(history, observedStart, now, now) / (now - observedStart));
  return { cells: out, availability };
}

/** Seven rolling 24h windows ending now, oldest first. */
export function buildDaily(history: StatSession[], now: number, days = 7): Array<number | null> {
  const first = history.length ? history[0].s : null;
  const out: Array<number | null> = [];
  for (let i = days - 1; i >= 0; i--) {
    const to = now - i * DAY;
    const from = to - DAY;
    if (first === null || to <= first) { out.push(null); continue; }
    const observedFrom = Math.max(from, first);
    out.push(Math.min(1, onlineMs(history, observedFrom, to, now) / (to - observedFrom)));
  }
  return out;
}

const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : undefined);

export function summarize(st: BotStats, now = Date.now()): BotStatsSummary {
  const ribbon = buildRibbon(st.history, now);
  const open = openOf(st);
  return {
    profileId: st.profileId,
    sessions: st.sessions,
    kicks: st.kicks,
    errors: st.errors,
    reconnects: st.reconnects,
    totalUptimeSec: st.totalUptimeSec + (open ? Math.round((now - open.s) / 1000) : 0),
    lastOnlineAt: iso(st.lastOnlineAt),
    lastOfflineAt: iso(st.lastOfflineAt),
    ribbon: ribbon.cells,
    availability24h: ribbon.availability,
    daily: buildDaily(st.history, now),
  };
}

// ---- store ------------------------------------------------------------------------------------
export interface StatsPersistence {
  load(ids: string[]): Promise<Map<string, BotStats>>;
  save(st: BotStats): Promise<void>;
}

/**
 * In-memory cache in front of a persistence adapter. Mutations for one bot are applied strictly in order,
 * writes are coalesced (`saveDelayMs`), and a heartbeat keeps `updatedAt` fresh while a session is open.
 */
export class StatsStore {
  private cache = new Map<string, BotStats>();
  private chains = new Map<string, Promise<unknown>>();
  private dirty = new Set<string>();
  private saveTimer: NodeJS.Timeout | null = null;
  private beatTimer: NodeJS.Timeout | null = null;

  constructor(
    private store: StatsPersistence,
    private opts: { saveDelayMs?: number; heartbeatMs?: number; now?: () => number } = {}
  ) {}

  private now() { return this.opts.now ? this.opts.now() : Date.now(); }

  private async ensure(ids: string[], userIds?: Record<string, string>) {
    const missing = ids.filter((id) => !this.cache.has(id));
    if (missing.length) {
      let loaded = new Map<string, BotStats>();
      try { loaded = await this.store.load(missing); } catch { /* serve empty stats; never block the bot */ }
      for (const id of missing) {
        if (this.cache.has(id)) continue; // a concurrent call already filled it
        const st = loaded.get(id) ?? emptyStats(id, userIds?.[id] ?? '', this.now());
        if (!st.userId && userIds?.[id]) st.userId = userIds[id];
        closeStaleSessions(st, this.now());
        this.cache.set(id, st);
      }
    }
  }

  /** Serialised read-modify-write for one bot. The event time is captured now, not when the update is applied. */
  private mutate(profileId: string, userId: string, fn: (st: BotStats, at: number) => void): Promise<void> {
    const at = this.now();
    const prev = this.chains.get(profileId) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        await this.ensure([profileId], { [profileId]: userId });
        const st = this.cache.get(profileId)!;
        fn(st, at);
        this.dirty.add(profileId);
        this.scheduleSave();
      })
      .catch(() => { /* stats must never break a bot */ });
    this.chains.set(profileId, next);
    return next;
  }

  onOnline(profileId: string, userId: string, opts: { reconnect?: boolean } = {}) {
    return this.mutate(profileId, userId, (st, now) => openSession(st, now, opts));
  }

  /** `kicked` and `error` also bump their counters; every kind closes the open session. */
  onOffline(profileId: string, userId: string, kind: 'offline' | 'kicked' | 'error') {
    return this.mutate(profileId, userId, (st, now) => {
      if (kind === 'kicked') recordKick(st, now);
      if (kind === 'error') recordError(st, now);
      closeSession(st, now);
    });
  }

  async summaries(ids: string[], userIds: Record<string, string> = {}): Promise<Record<string, BotStatsSummary>> {
    await this.ensure(ids, userIds);
    const now = this.now();
    const out: Record<string, BotStatsSummary> = {};
    for (const id of ids) out[id] = summarize(this.cache.get(id)!, now);
    return out;
  }

  async summary(profileId: string, userId: string): Promise<BotStatsSummary> {
    return (await this.summaries([profileId], { [profileId]: userId }))[profileId];
  }

  forget(profileId: string) {
    this.cache.delete(profileId);
    this.dirty.delete(profileId);
    this.chains.delete(profileId);
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.flush(); }, this.opts.saveDelayMs ?? 3_000);
    this.saveTimer.unref?.();
  }

  /** Writes every changed document now (after queued updates have landed). Safe to call repeatedly. */
  async flush() {
    await Promise.all(Array.from(this.chains.values()));
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const ids = Array.from(this.dirty);
    this.dirty.clear();
    await Promise.all(ids.map(async (id) => {
      const st = this.cache.get(id);
      if (!st) return;
      try { await this.store.save(st); } catch { this.dirty.add(id); /* retry on the next flush */ }
    }));
  }

  /** Starts the heartbeat: keeps `updatedAt` current for bots that are online so a crash loses little time. */
  start() {
    if (this.beatTimer) return;
    this.beatTimer = setInterval(() => {
      const now = this.now();
      for (const [id, st] of this.cache) {
        if (openOf(st)) { st.updatedAt = now; this.dirty.add(id); }
      }
      void this.flush();
    }, this.opts.heartbeatMs ?? 10 * 60_000);
    this.beatTimer.unref?.();
  }

  stop() {
    if (this.beatTimer) { clearInterval(this.beatTimer); this.beatTimer = null; }
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
  }
}

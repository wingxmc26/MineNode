import mineflayer from 'mineflayer';
import { FeatureRuntime, type RuntimeFeature } from './features.js';

export type BotStatus = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'error';
type Emit = (room: string, event: string, payload: unknown) => void;

export interface ReconnectCfg {
  enabled: boolean;
  delaySec: number;
  maxDelaySec: number;
  maxAttempts: number; // 0 = unlimited
  backoff: boolean;
  kickCooldownSec: number;
}
export interface AutomationCfg {
  autoEat: { enabled: boolean; hungerThreshold: number };
  autoArmor: { enabled: boolean };
  autoTotem: { enabled: boolean };
  antiAfk: { enabled: boolean; minIntervalSec: number; maxIntervalSec: number };
  guardMode: { enabled: boolean; range: number };
  autoFish: { enabled: boolean };
  authMe: { enabled: boolean };
  humanize: { enabled: boolean; lookSteps: number; jitterPct: number };
  respawnGraceSec: number;
  uploadLogs: boolean;
}
export interface BotProfile {
  id: string;
  ownerId: string;
  name: string;
  host: string;
  port: number;
  version: string;
  username: string;
  reconnect: ReconnectCfg;
  automation: AutomationCfg;
}
export interface SessionDeps {
  emit: Emit;
  onStatus: (s: BotSession) => void;
  persistLog: (s: BotSession, level: string, message: string) => void;
  uploadLog: (s: BotSession, text: string) => Promise<void>;
}

export interface LogLine { t: number; level: 'info' | 'warn' | 'error' | 'debug'; msg: string }
export interface ChatLine { t: number; kind: 'chat' | 'system' | 'self'; text: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const MAX_LOG = 300;
const MAX_CHAT = 200;

function simplifyNbt(n: any): any {
  if (n && typeof n === 'object' && !Array.isArray(n) && 'type' in n && 'value' in n) return simplifyNbt(n.value);
  if (Array.isArray(n)) return n.map(simplifyNbt);
  if (n && typeof n === 'object') return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, simplifyNbt(v)]));
  return n;
}
function flatten(x: any): string {
  if (x == null) return '';
  if (typeof x === 'string') {
    try {
      const p = JSON.parse(x);
      if (p && typeof p === 'object') return flatten(p);
    } catch { /* plain string */ }
    return x;
  }
  if (Array.isArray(x)) return x.map(flatten).join('');
  if (typeof x === 'object') {
    let s = '';
    if (typeof x.text === 'string') s += x.text;
    else if (typeof x.translate === 'string') s += x.translate;
    if (x.extra) s += flatten(x.extra);
    if (Array.isArray(x.with)) s += ' ' + x.with.map(flatten).join(' ');
    return s;
  }
  return String(x);
}
export function reasonToText(reason: unknown): string {
  const t = flatten(simplifyNbt(reason)).replace(/§./g, '').trim();
  return (t || JSON.stringify(reason) || 'Unknown reason').slice(0, 300);
}

const ARMOR_RANK: Record<string, number> = { leather: 1, golden: 2, chainmail: 3, copper: 2.5, iron: 4, turtle: 2.5, diamond: 5, netherite: 6 };
const ARMOR_SLOTS: { suffix: string; dest: string; slot: number }[] = [
  { suffix: '_helmet', dest: 'head', slot: 5 },
  { suffix: '_chestplate', dest: 'torso', slot: 6 },
  { suffix: '_leggings', dest: 'legs', slot: 7 },
  { suffix: '_boots', dest: 'feet', slot: 8 },
];
const armorScore = (name?: string) => (name ? (ARMOR_RANK[name.split('_')[0]] ?? 0) : 0);
const BAD_FOOD = new Set(['rotten_flesh', 'spider_eye', 'pufferfish', 'poisonous_potato', 'chorus_fruit', 'suspicious_stew', 'enchanted_golden_apple', 'golden_apple']);
const CHEAT_WORDS = /(fly|speed|cheat|hack|anti-?cheat|illegal|invalid|moved too|suspicious|exploit|kill ?aura|reach)/i;

export class BotSession {
  status: BotStatus = 'offline';
  bot: any = null;
  logs: LogLine[] = [];
  chat: ChatLine[] = [];
  connectedAt: number | null = null;
  startedAt: number | null = null;
  attempts = 0;
  manualStop = false;
  lastError: { message: string; code?: string; at: number } | null = null;
  lastKick: { reason: string; at: number } | null = null;
  kicks = 0;
  nextReconnectAt: number | null = null;
  reconnectHistory: { at: number; attempt: number; reason: string; delaySec: number }[] = [];
  forcedMoves: number[] = [];
  forcedMoveTotal = 0;
  graceUntil = 0;
  pkts = 0;
  pktRate = 0;
  stats = { catches: 0, attacks: 0, armorEquips: 0, totemEquips: 0, meals: 0, afkActions: 0 };
  diagnostics: { lastConnectMs: number | null; lastPingMs: number | null; resolvedVersion: string | null } = {
    lastConnectMs: null, lastPingMs: null, resolvedVersion: null,
  };

  private gen = 0;
  private timers = new Set<NodeJS.Timeout>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private telemetryTimer: NodeJS.Timeout | null = null;
  private loopsStarted = false;
  private eating = false;
  private fishing = false;
  private busy = false;
  private lastSay = 0;
  private lastAuthMe = 0;
  private warned = new Map<string, number>();
  private sessionLines: string[] = [];
  private attemptStartedAt = 0;
  private lastPktSample = Date.now();
  private features: FeatureRuntime;
  private authPassword = '';

  constructor(
    public profile: BotProfile,
    private deps: SessionDeps,
    secrets: { authmePassword?: string },
    features: RuntimeFeature[],
  ) {
    this.authPassword = secrets.authmePassword ?? '';
    this.features = new FeatureRuntime(
      (t) => void this.say(t, 'feature').catch(() => undefined),
      () => this.profile.username,
      (m) => this.log('info', m),
    );
    this.features.load(features);
  }

  // ---------- public API ----------
  get id() { return this.profile.id; }
  get ownerId() { return this.profile.ownerId; }
  get active() { return this.status !== 'offline' && this.status !== 'error'; }

  start() {
    if (this.active) return;
    this.manualStop = false;
    this.attempts = 0;
    this.lastError = null;
    this.startedAt = Date.now();
    this.sessionLines = [];
    this.log('info', `Starting bot "${this.profile.name}" → ${this.profile.host}:${this.profile.port}`);
    this.connect();
  }

  async stop(reason = 'Stopped by user') {
    this.manualStop = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.nextReconnectAt = null;
    this.log('info', reason);
    this.teardownBot();
    this.features.dispose();
    this.connectedAt = null;
    this.setStatus('offline');
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    this.telemetryTimer = null;
    if (this.profile.automation.uploadLogs && this.sessionLines.length) {
      await this.deps.uploadLog(this, this.sessionLines.join('\n')).catch(() => undefined);
    }
  }

  dispose() {
    this.manualStop = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.teardownBot();
    this.features.dispose();
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    this.telemetryTimer = null;
  }

  updateProfile(p: BotProfile, secrets?: { authmePassword?: string }) {
    this.profile = p;
    if (secrets?.authmePassword !== undefined) this.authPassword = secrets.authmePassword;
  }
  reloadFeatures(list: RuntimeFeature[]) { this.features.load(list); }

  async say(text: string, source: 'user' | 'feature' | 'auto' = 'user') {
    const bot = this.bot;
    if (!bot || this.status !== 'online') throw new Error('Bot is not online');
    const clean = text.replace(/[\r\n]+/g, ' ').slice(0, 256);
    if (!clean) return;
    const wait = this.lastSay + 1200 - Date.now();
    if (wait > 0) {
      if (source !== 'user') await sleep(wait);
      else throw new Error('Slow down: one message per second');
    }
    this.lastSay = Date.now();
    bot.chat(clean);
    this.pushChat({ t: Date.now(), kind: 'self', text: clean });
  }

  // ---------- connection ----------
  private connect() {
    this.teardownBot(); // bumps this.gen, invalidating handlers/loops of any previous bot
    const gen = this.gen;
    this.loopsStarted = false;
    this.setStatus('connecting');
    this.attemptStartedAt = Date.now();
    const p = this.profile;
    const opts: any = {
      host: p.host,
      port: p.port,
      username: p.username,
      auth: 'offline',
      connectTimeout: 30_000,
      checkTimeoutInterval: 45_000,
      hideErrors: true,
    };
    if (p.version && p.version !== 'auto') opts.version = p.version;

    let bot: any;
    try {
      bot = mineflayer.createBot(opts);
    } catch (e: any) {
      this.fail(e);
      return;
    }
    this.bot = bot;
    if (!this.telemetryTimer) this.telemetryTimer = setInterval(() => this.tick(), 2000);

    try {
      bot._client?.on('packet', () => { this.pkts++; });
    } catch { /* ignore */ }

    bot.on('login', () => {
      if (gen !== this.gen) return;
      this.diagnostics.lastConnectMs = Date.now() - this.attemptStartedAt;
      this.diagnostics.resolvedVersion = bot.version ?? null;
      this.log('info', `Logged in (protocol ${bot.version}) after ${this.diagnostics.lastConnectMs}ms`);
    });
    bot.on('spawn', () => {
      if (gen !== this.gen) return;
      const first = this.status !== 'online';
      this.graceUntil = Date.now() + this.profile.automation.respawnGraceSec * 1000;
      if (first) {
        this.connectedAt = Date.now();
        this.attempts = 0;
        this.setStatus('online');
        this.log('info', 'Spawned in the world');
      }
      if (!this.loopsStarted) {
        this.loopsStarted = true;
        this.features.onSpawn();
        this.startLoops(bot, gen);
      }
    });
    bot.on('respawn', () => {
      this.graceUntil = Date.now() + this.profile.automation.respawnGraceSec * 1000;
      this.log('info', `Respawned; automation grace period ${this.profile.automation.respawnGraceSec}s`);
    });
    bot.on('death', () => this.log('warn', 'Bot died'));
    bot.on('health', () => void this.tryEat());
    bot.on('forcedMove', () => {
      this.forcedMoves.push(Date.now());
      this.forcedMoveTotal++;
    });
    bot.on('messagestr', (msg: string, position: string) => {
      if (gen !== this.gen || !msg) return;
      this.pushChat({ t: Date.now(), kind: position === 'chat' ? 'chat' : 'system', text: msg.slice(0, 400) });
      this.handleAuthMe(msg);
    });
    bot.on('chat', (username: string, message: string) => {
      if (gen === this.gen) this.features.onChat(username, message);
    });
    bot.on('playerJoined', (pl: any) => {
      if (gen === this.gen && this.status === 'online') this.features.onPlayerJoin(pl.username);
    });
    bot.on('kicked', (reason: unknown) => {
      if (gen !== this.gen) return;
      const text = reasonToText(reason);
      this.lastKick = { reason: text, at: Date.now() };
      this.kicks++;
      this.log('error', `Kicked: ${text}`, true);
    });
    bot.on('error', (err: any) => {
      if (gen !== this.gen) return;
      this.lastError = { message: String(err?.message ?? err).slice(0, 300), code: err?.code, at: Date.now() };
      this.log('error', `Connection error: ${this.lastError.message}`, true);
    });
    bot.on('end', (reason: string) => {
      if (gen !== this.gen) return;
      this.log('warn', `Disconnected (${reason || 'unknown'})`, true);
      this.connectedAt = null;
      this.onDisconnected(reason || 'connection closed');
    });
  }

  private onDisconnected(reason: string) {
    this.teardownBot();
    if (this.manualStop) return this.setStatus('offline');
    const r = this.profile.reconnect;
    if (!r.enabled || (r.maxAttempts > 0 && this.attempts >= r.maxAttempts)) {
      this.nextReconnectAt = null;
      this.setStatus(this.lastError || this.lastKick ? 'error' : 'offline');
      if (r.enabled) this.log('error', `Gave up after ${this.attempts} reconnect attempts`, true);
      return;
    }
    this.attempts++;
    let delay = r.backoff ? Math.min(r.delaySec * 2 ** (this.attempts - 1), r.maxDelaySec) : r.delaySec;
    const kickedRecently = this.lastKick && Date.now() - this.lastKick.at < 15_000;
    if (kickedRecently) delay = Math.max(delay, r.kickCooldownSec);
    this.reconnectHistory.push({ at: Date.now(), attempt: this.attempts, reason: kickedRecently ? `Kicked: ${this.lastKick!.reason}` : reason, delaySec: delay });
    if (this.reconnectHistory.length > 50) this.reconnectHistory.shift();
    this.nextReconnectAt = Date.now() + delay * 1000;
    this.setStatus('reconnecting');
    this.log('info', `Reconnecting in ${delay}s (attempt ${this.attempts}${r.maxAttempts ? '/' + r.maxAttempts : ''})`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.nextReconnectAt = null;
      if (!this.manualStop) this.connect();
    }, delay * 1000);
  }

  private fail(e: any) {
    this.lastError = { message: String(e?.message ?? e).slice(0, 300), at: Date.now() };
    this.log('error', `Could not start bot: ${this.lastError.message}`, true);
    this.onDisconnected(this.lastError.message);
  }

  /** Removes listeners, stops all loops/timers and closes the socket. Safe to call repeatedly. */
  private teardownBot() {
    this.gen++; // invalidates every loop/handler bound to the old bot
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.features.dispose();
    this.eating = this.fishing = this.busy = false;
    const b = this.bot;
    this.bot = null;
    if (!b) return;
    try {
      b.removeAllListeners();
      b.on('error', () => undefined);
      b.quit?.();
    } catch { /* ignore */ }
    try { b.end?.(); } catch { /* ignore */ }
  }

  // ---------- state helpers ----------
  private setStatus(s: BotStatus) {
    if (this.status === s) return;
    this.status = s;
    this.deps.onStatus(this);
    this.deps.emit(`bot:${this.id}`, 'bot:status', this.statusPayload());
    this.deps.emit(`user:${this.ownerId}`, 'bot:status', this.statusPayload());
  }
  statusPayload() {
    return { botId: this.id, status: this.status, nextReconnectAt: this.nextReconnectAt, attempts: this.attempts, lastError: this.lastError, lastKick: this.lastKick };
  }
  log(level: LogLine['level'], msg: string, persist = false) {
    const line: LogLine = { t: Date.now(), level, msg };
    this.logs.push(line);
    if (this.logs.length > MAX_LOG) this.logs.shift();
    if (this.sessionLines.length < 5000) this.sessionLines.push(`${new Date(line.t).toISOString()} [${level}] ${msg}`);
    this.deps.emit(`bot:${this.id}`, 'bot:log', line);
    if (persist || level === 'error') this.deps.persistLog(this, level, msg);
    else if (/^(Starting|Spawned|Stopped|Reconnecting)/.test(msg)) this.deps.persistLog(this, level, msg);
  }
  private warnOnce(key: string, msg: string, everyMs = 60_000) {
    if (Date.now() - (this.warned.get(key) ?? 0) < everyMs) return;
    this.warned.set(key, Date.now());
    this.log('warn', msg);
  }
  private pushChat(c: ChatLine) {
    this.chat.push(c);
    if (this.chat.length > MAX_CHAT) this.chat.shift();
    this.deps.emit(`bot:${this.id}`, 'bot:chat', c);
  }
  private inGrace() { return Date.now() < this.graceUntil; }

  private tick() {
    const nowMs = Date.now();
    this.forcedMoves = this.forcedMoves.filter((t) => nowMs - t < 60_000);
    const dt = (nowMs - this.lastPktSample) / 1000;
    this.pktRate = dt > 0 ? Math.round(this.pkts / dt) : 0;
    this.pkts = 0;
    this.lastPktSample = nowMs;
    if (this.status === 'online') {
      this.diagnostics.lastPingMs = this.bot?.player?.ping ?? null;
      this.deps.emit(`bot:${this.id}`, 'bot:telemetry', this.telemetry());
    }
  }

  // ---------- telemetry (only values that exist in real bot state) ----------
  telemetry() {
    const bot = this.bot;
    const online = !!bot && this.status === 'online';
    const pos = online && bot.entity?.position ? bot.entity.position : null;
    const round = (n: number) => Math.round(n * 100) / 100;

    const players = online
      ? Object.values(bot.players as Record<string, any>).map((p: any) => ({
          username: p.username,
          ping: p.ping ?? null,
          gamemode: p.gamemode ?? null,
          position: p.entity?.position ? { x: round(p.entity.position.x), y: round(p.entity.position.y), z: round(p.entity.position.z) } : null,
        }))
      : [];

    const inventory = online ? bot.inventory.items().map((i: any) => ({ name: i.name, displayName: i.displayName, count: i.count, slot: i.slot })) : [];
    const slot = (n: number) => (online ? bot.inventory.slots[n]?.name ?? null : null);

    const forced = this.forcedMoves.length;
    const factors: string[] = [];
    let score = 0;
    if (forced >= 10) { score += 2; factors.push(`${forced} server position corrections in the last minute`); }
    else if (forced >= 3) { score += 1; factors.push(`${forced} server position corrections in the last minute`); }
    if (this.lastKick && CHEAT_WORDS.test(this.lastKick.reason) && Date.now() - this.lastKick.at < 30 * 60_000) { score += 2; factors.push('Recent kick reason mentions cheating/movement'); }
    if (this.kicks >= 3) { score += 1; factors.push(`${this.kicks} kicks this session`); }

    return {
      botId: this.id,
      status: this.status,
      uptimeSec: this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      ping: online ? bot.player?.ping ?? null : null,
      health: online ? bot.health ?? null : null,
      food: online ? bot.food ?? null : null,
      saturation: online ? bot.foodSaturation ?? null : null,
      oxygen: online ? bot.oxygenLevel ?? null : null,
      level: online ? bot.experience?.level ?? null : null,
      position: pos ? { x: round(pos.x), y: round(pos.y), z: round(pos.z) } : null,
      yaw: online && bot.entity ? round(bot.entity.yaw) : null,
      pitch: online && bot.entity ? round(bot.entity.pitch) : null,
      onGround: online && bot.entity ? !!bot.entity.onGround : null,
      dimension: online ? bot.game?.dimension ?? null : null,
      gameMode: online ? bot.game?.gameMode ?? null : null,
      players,
      inventory,
      equipment: { hand: online ? bot.heldItem?.name ?? null : null, offhand: slot(45), head: slot(5), chest: slot(6), legs: slot(7), feet: slot(8) },
      server: {
        host: this.profile.host,
        port: this.profile.port,
        version: online ? bot.version ?? null : this.diagnostics.resolvedVersion,
        difficulty: online ? bot.game?.difficulty ?? null : null,
        maxPlayers: online ? bot.game?.maxPlayers ?? null : null,
        onlinePlayers: players.length || null,
        serverBrand: online ? bot.game?.serverBrand ?? null : null,
      },
      monitoring: {
        positionCorrectionsLastMin: forced,
        positionCorrectionsTotal: this.forcedMoveTotal,
        packetsPerSec: this.pktRate,
        graceRemainingSec: Math.max(0, Math.ceil((this.graceUntil - Date.now()) / 1000)),
        kicks: this.kicks,
        lastKick: this.lastKick,
        antiCheatRisk: { level: score >= 3 ? 'high' : score >= 1 ? 'elevated' : 'low', factors, basis: 'Heuristic derived from observed server corrections and kick reasons' },
      },
      diagnostics: { ...this.diagnostics, attempts: this.attempts, nextReconnectAt: this.nextReconnectAt, lastError: this.lastError },
      automation: { eating: this.eating, fishing: this.fishing, ...this.stats },
      reconnectHistory: this.reconnectHistory.slice(-20),
    };
  }

  snapshot() {
    return { profileId: this.id, status: this.status, telemetry: this.telemetry(), logs: this.logs.slice(-150), chat: this.chat.slice(-100) };
  }

  // ---------- automation ----------
  private loop(gen: number, name: string, fn: () => Promise<void> | void, delayMs: () => number) {
    const run = async () => {
      if (gen !== this.gen || !this.bot) return;
      try { await fn(); } catch (e: any) { this.warnOnce(`loop:${name}`, `[${name}] ${String(e?.message ?? e).slice(0, 160)}`); }
      if (gen !== this.gen || !this.bot) return;
      const t = setTimeout(() => { this.timers.delete(t); void run(); }, delayMs());
      this.timers.add(t);
    };
    const t0 = setTimeout(() => { this.timers.delete(t0); void run(); }, delayMs());
    this.timers.add(t0);
  }

  private jitter(ms: number) {
    const h = this.profile.automation.humanize;
    if (!h.enabled) return ms;
    const j = h.jitterPct / 100;
    return ms * rand(1 - j, 1 + j);
  }

  private startLoops(bot: any, gen: number) {
    this.loop(gen, 'auto-eat', () => this.tryEat(), () => 4000);
    this.loop(gen, 'auto-armor', () => this.tryArmor(), () => 15_000);
    this.loop(gen, 'auto-totem', () => this.tryTotem(), () => 3000);
    this.loop(gen, 'anti-afk', () => this.afkStep(), () => {
      const a = this.profile.automation.antiAfk;
      const lo = Math.min(a.minIntervalSec, a.maxIntervalSec), hi = Math.max(a.minIntervalSec, a.maxIntervalSec);
      return this.jitter(rand(lo, hi) * 1000);
    });
    this.loop(gen, 'guard', () => this.guardStep(), () => this.jitter(550));
    this.loop(gen, 'auto-fish', () => this.fishStep(), () => (this.profile.automation.autoFish.enabled ? 800 : 3000));
    void bot;
  }

  private async tryEat() {
    const a = this.profile.automation.autoEat;
    const bot = this.bot;
    if (!a.enabled || !bot || this.eating || this.status !== 'online') return;
    if (typeof bot.food !== 'number' || bot.food >= a.hungerThreshold) return;
    const foods = bot.registry?.foodsByName ?? {};
    const candidates = bot.inventory.items().filter((i: any) => foods[i.name] && !BAD_FOOD.has(i.name));
    candidates.sort((x: any, y: any) => (foods[y.name].foodPoints ?? 0) - (foods[x.name].foodPoints ?? 0));
    const food = candidates[0];
    if (!food) return this.warnOnce('nofood', 'Auto Eat: hungry but no safe food in inventory');
    this.eating = true;
    try {
      await bot.equip(food, 'hand');
      await bot.consume();
      this.stats.meals++;
    } finally {
      this.eating = false;
    }
  }

  private async tryArmor() {
    const bot = this.bot;
    if (!this.profile.automation.autoArmor.enabled || !bot || this.status !== 'online' || this.inGrace()) return;
    for (const s of ARMOR_SLOTS) {
      const current = bot.inventory.slots[s.slot]?.name as string | undefined;
      const best = bot.inventory.items()
        .filter((i: any) => i.name.endsWith(s.suffix))
        .sort((a: any, b: any) => armorScore(b.name) - armorScore(a.name))[0];
      if (best && armorScore(best.name) > armorScore(current)) {
        await bot.equip(best, s.dest);
        this.stats.armorEquips++;
        this.log('info', `Auto Armor: equipped ${best.name}`);
      }
    }
  }

  private async tryTotem() {
    const bot = this.bot;
    if (!this.profile.automation.autoTotem.enabled || !bot || this.status !== 'online') return;
    if (bot.inventory.slots[45]?.name === 'totem_of_undying') return;
    const totem = bot.inventory.items().find((i: any) => i.name === 'totem_of_undying');
    if (!totem) return;
    await bot.equip(totem, 'off-hand');
    this.stats.totemEquips++;
    this.log('info', 'Auto Totem: equipped Totem of Undying in off-hand');
  }

  private async smoothLook(yaw: number, pitch: number) {
    const bot = this.bot;
    if (!bot?.entity) return;
    const h = this.profile.automation.humanize;
    const steps = h.enabled ? Math.max(1, h.lookSteps) : 1;
    const y0 = bot.entity.yaw, p0 = bot.entity.pitch;
    for (let i = 1; i <= steps; i++) {
      if (!this.bot) return;
      await bot.look(y0 + ((yaw - y0) * i) / steps, p0 + ((pitch - p0) * i) / steps, true);
      if (steps > 1) await sleep(rand(25, 55));
    }
  }

  private async afkStep() {
    const a = this.profile.automation.antiAfk;
    const bot = this.bot;
    if (!a.enabled || !bot || this.status !== 'online' || this.inGrace() || this.fishing || this.eating || this.busy) return;
    this.busy = true;
    try {
      const action = ['look', 'look', 'jump', 'walk', 'sneak'][Math.floor(Math.random() * 5)];
      if (action === 'look') {
        await this.smoothLook(bot.entity.yaw + rand(-1.2, 1.2), Math.max(-0.6, Math.min(0.6, bot.entity.pitch + rand(-0.3, 0.3))));
      } else if (action === 'jump') {
        bot.setControlState('jump', true);
        await sleep(rand(150, 300));
        bot.setControlState('jump', false);
      } else if (action === 'walk') {
        bot.setControlState('forward', true);
        await sleep(rand(250, 700));
        bot.setControlState('forward', false);
        bot.setControlState('back', true);
        await sleep(rand(250, 700));
        bot.setControlState('back', false);
      } else {
        bot.setControlState('sneak', true);
        await sleep(rand(400, 1000));
        bot.setControlState('sneak', false);
      }
      this.stats.afkActions++;
    } finally {
      this.busy = false;
      try { ['forward', 'back', 'jump', 'sneak'].forEach((c) => this.bot?.setControlState(c, false)); } catch { /* ignore */ }
    }
  }

  private lastAttack = 0;
  private async guardStep() {
    const g = this.profile.automation.guardMode;
    const bot = this.bot;
    if (!g.enabled || !bot?.entity || this.status !== 'online' || this.inGrace() || this.eating) return;
    const target = bot.nearestEntity((e: any) => {
      const hostile = e.type === 'hostile' || e.kind === 'Hostile mobs';
      return hostile && e.isValid !== false && e.position.distanceTo(bot.entity.position) <= g.range;
    });
    if (!target) return;
    if (Date.now() - this.lastAttack < this.jitter(650)) return;
    const sword = bot.inventory.items().filter((i: any) => i.name.endsWith('_sword')).sort((a: any, b: any) => armorScore(b.name) - armorScore(a.name))[0];
    if (sword && bot.heldItem?.name !== sword.name) await bot.equip(sword, 'hand').catch(() => undefined);
    await bot.lookAt(target.position.offset(0, (target.height ?? 1.6) * 0.8, 0), !this.profile.automation.humanize.enabled);
    bot.attack(target);
    this.lastAttack = Date.now();
    this.stats.attacks++;
  }

  private async fishStep() {
    const bot = this.bot;
    if (!this.profile.automation.autoFish.enabled || !bot?.entity || this.status !== 'online' || this.fishing || this.eating || this.inGrace()) return;
    const rod = bot.inventory.items().find((i: any) => i.name === 'fishing_rod');
    if (!rod) return this.warnOnce('norod', 'Auto Fish: no fishing rod in inventory');
    const waterId = bot.registry?.blocksByName?.water?.id;
    const water = waterId !== undefined ? bot.findBlock({ matching: waterId, maxDistance: 6 }) : null;
    if (!water) return this.warnOnce('nowater', 'Auto Fish: no water within 6 blocks');
    this.fishing = true;
    try {
      await bot.equip(rod, 'hand');
      await bot.lookAt(water.position.offset(0.5, 0.9, 0.5));
      await bot.fish();
      this.stats.catches++;
    } catch (e: any) {
      if (!/cancel/i.test(String(e?.message))) throw e;
    } finally {
      this.fishing = false;
    }
  }

  private handleAuthMe(msg: string) {
    if (!this.profile.automation.authMe.enabled || !this.authPassword) return;
    if (Date.now() - this.lastAuthMe < 4000) return;
    const lower = msg.toLowerCase();
    let cmd: string | null = null;
    if (/\/register/.test(lower)) cmd = `/register ${this.authPassword} ${this.authPassword}`;
    else if (/\/login/.test(lower)) cmd = `/login ${this.authPassword}`;
    if (!cmd || !this.bot) return;
    this.lastAuthMe = Date.now();
    this.bot.chat(cmd);
    this.log('info', `AuthMe: sent ${cmd.startsWith('/register') ? '/register' : '/login'} (password hidden)`);
  }
}

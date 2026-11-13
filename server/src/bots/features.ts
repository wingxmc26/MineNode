import { z } from 'zod';

/**
 * Marketplace features are DECLARATIVE. They never contain executable code: each feature has a `kind`
 * that maps to a fixed, built-in handler, and a validated JSON config. Users (and admins) can only
 * choose a kind and fill in its config. This is the sandbox: there is no eval, no require, no fs/net access.
 */
const chatText = z.string().trim().min(1).max(200).refine((s) => !/[\r\n]/.test(s), 'No line breaks');

export const featureConfigSchemas = {
  'chat-responder': z.object({
    rules: z
      .array(z.object({ match: z.string().trim().min(1).max(64), reply: chatText, caseSensitive: z.boolean().default(false) }))
      .min(1)
      .max(20),
    cooldownSec: z.number().int().min(2).max(3600).default(5),
  }),
  'interval-message': z.object({
    message: chatText,
    everySec: z.number().int().min(30).max(86400).default(300),
  }),
  'join-greeter': z.object({
    message: chatText, // supports {player}
    cooldownSec: z.number().int().min(5).max(3600).default(30),
  }),
  'spawn-command': z.object({
    commands: z.array(chatText).min(1).max(5),
    delaySec: z.number().int().min(0).max(60).default(3),
  }),
} as const;

export type FeatureKind = keyof typeof featureConfigSchemas;
export const FEATURE_KINDS = Object.keys(featureConfigSchemas) as FeatureKind[];

export const featureKindInfo: Record<FeatureKind, { label: string; description: string }> = {
  'chat-responder': { label: 'Chat responder', description: 'Reply automatically when chat contains a phrase.' },
  'interval-message': { label: 'Scheduled message', description: 'Send a chat message or command on a fixed interval.' },
  'join-greeter': { label: 'Join greeter', description: 'Greet players when they join. Use {player} for the name.' },
  'spawn-command': { label: 'Spawn commands', description: 'Run commands once after the bot spawns.' },
};

export function validateFeatureConfig(kind: string, config: unknown): any {
  if (!(kind in featureConfigSchemas)) throw new Error(`Unknown feature kind: ${kind}`);
  const r = featureConfigSchemas[kind as FeatureKind].safeParse(config ?? {});
  if (!r.success) throw new Error(r.error.issues[0] ? `${r.error.issues[0].path.join('.')}: ${r.error.issues[0].message}` : 'Invalid config');
  return r.data;
}

export interface RuntimeFeature {
  featureId: string;
  kind: string;
  config: any;
}

/** Executes declarative features against a bot. Output goes only through `say`, which is rate limited. */
export class FeatureRuntime {
  private timers: NodeJS.Timeout[] = [];
  private lastFire = new Map<string, number>();
  private features: RuntimeFeature[] = [];
  private spawned = false;

  constructor(
    private say: (text: string) => void,
    private botName: () => string,
    private log: (msg: string) => void,
  ) {}

  load(features: RuntimeFeature[]) {
    this.stopTimers();
    this.features = features.filter((f) => f.kind in featureConfigSchemas);
    if (this.spawned) this.startTimers();
  }

  private startTimers() {
    this.stopTimers();
    for (const f of this.features) {
      if (f.kind === 'interval-message') {
        const c = f.config;
        this.timers.push(setInterval(() => this.say(c.message), Math.max(30, c.everySec) * 1000));
      }
    }
  }

  private stopTimers() {
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
  }

  private cooled(key: string, sec: number) {
    const t = Date.now();
    if (t - (this.lastFire.get(key) ?? 0) < sec * 1000) return false;
    this.lastFire.set(key, t);
    return true;
  }

  onSpawn() {
    if (this.spawned) return;
    this.spawned = true;
    this.startTimers();
    for (const f of this.features) {
      if (f.kind === 'spawn-command') {
        (f.config.commands as string[]).forEach((cmd, i) =>
          this.timers.push(setTimeout(() => this.say(cmd), (f.config.delaySec + i * 2) * 1000)),
        );
        this.log(`Feature ${f.featureId}: scheduled ${f.config.commands.length} spawn command(s)`);
      }
    }
  }

  onChat(username: string, message: string) {
    if (username === this.botName()) return;
    for (const f of this.features) {
      if (f.kind !== 'chat-responder') continue;
      for (const rule of f.config.rules as { match: string; reply: string; caseSensitive: boolean }[]) {
        const hay = rule.caseSensitive ? message : message.toLowerCase();
        const needle = rule.caseSensitive ? rule.match : rule.match.toLowerCase();
        if (hay.includes(needle) && this.cooled(`${f.featureId}:${rule.match}`, f.config.cooldownSec)) {
          this.say(rule.reply);
          break;
        }
      }
    }
  }

  onPlayerJoin(player: string) {
    if (player === this.botName()) return;
    for (const f of this.features) {
      if (f.kind === 'join-greeter' && this.cooled(`${f.featureId}:${player}`, f.config.cooldownSec)) {
        const safe = player.replace(/[^\w.]/g, '').slice(0, 16);
        this.say((f.config.message as string).replaceAll('{player}', safe));
      }
    }
  }

  /** Stops timers and resets spawn state but keeps the loaded features so a reconnect re-applies them. */
  dispose() {
    this.stopTimers();
    this.spawned = false;
  }
}

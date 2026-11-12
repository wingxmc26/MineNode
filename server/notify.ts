import type { AlertEvent, NotificationSettings } from '../src/types.js';

/**
 * Discord alerts for bot events.
 *
 * Safety notes:
 *  - Only real Discord webhook URLs are accepted (fixed host allow-list), so this can never be used to make the
 *    server call an arbitrary address (SSRF).
 *  - The webhook URL contains a secret token. It is stored encrypted, never returned to the browser and never
 *    written to logs or error messages.
 *  - Messages carry `allowed_mentions: { parse: [] }` so a bot name or kick reason can't ping @everyone.
 */

export const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  discordEnabled: false,
  events: { online: true, offline: true, kicked: true, error: true },
};

const ALERT_EVENTS: AlertEvent[] = ['online', 'offline', 'kicked', 'error'];

export function validateDiscordWebhookUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const fail = { ok: false as const, error: 'Enter a Discord webhook URL (https://discord.com/api/webhooks/...).' };
  if (typeof raw !== 'string' || raw.length > 300) return fail;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return fail;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return fail;
  if (!DISCORD_HOSTS.has(u.hostname.toLowerCase())) return fail;
  if (!/^\/api(\/v\d+)?\/webhooks\/\d{15,25}\/[A-Za-z0-9._-]{20,120}$/.test(u.pathname)) return fail;
  return { ok: true, url: `https://${u.hostname.toLowerCase()}${u.pathname}` }; // query/hash dropped
}

export function normalizeNotifications(input: unknown): { ok: true; value: NotificationSettings } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Alert settings must be an object.' };
  const i = input as Record<string, any>;
  const events = { ...DEFAULT_NOTIFICATIONS.events };
  if (i.events !== undefined) {
    if (!i.events || typeof i.events !== 'object' || Array.isArray(i.events)) return { ok: false, error: 'Alert events must be an object.' };
    for (const ev of ALERT_EVENTS) if (i.events[ev] !== undefined) events[ev] = !!i.events[ev];
  }
  return { ok: true, value: { discordEnabled: i.discordEnabled === true, events } };
}

export function shouldNotify(settings: NotificationSettings | undefined, hasWebhook: boolean, event: AlertEvent): boolean {
  return !!settings && settings.discordEnabled === true && hasWebhook && settings.events?.[event] === true;
}

// ---- message building ---------------------------------------------------------------------------
const COLORS: Record<AlertEvent | 'test', number> = {
  online: 0x3fd48a,
  offline: 0x8b97a8,
  kicked: 0xf0b445,
  error: 0xf2685b,
  test: 0x62d0e8,
};
const TITLES: Record<AlertEvent | 'test', (bot: string) => string> = {
  online: (b) => `${b} is online`,
  offline: (b) => `${b} went offline`,
  kicked: (b) => `${b} was kicked`,
  error: (b) => `${b} lost its connection`,
  test: (b) => `Test alert for ${b}`,
};

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function buildDiscordPayload(
  event: AlertEvent | 'test',
  ctx: { botName: string; host: string; port: number; detail?: string; at?: Date }
) {
  const lines: string[] = [];
  if (event === 'test') lines.push('Discord alerts are connected. You will get a message like this when this bot changes state.');
  if (ctx.detail) lines.push(cut(ctx.detail, 900));
  return {
    username: 'MineNode',
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: cut(TITLES[event](ctx.botName), 200),
        description: lines.join('\n\n') || undefined,
        color: COLORS[event],
        timestamp: (ctx.at ?? new Date()).toISOString(),
        fields: [{ name: 'Server', value: cut(`${ctx.host}:${ctx.port}`, 200), inline: true }],
        footer: { text: 'MineNode' },
      },
    ],
  };
}

// ---- throttling ---------------------------------------------------------------------------------
/**
 * Keeps a flapping bot (connect, kick, reconnect, connect ...) from flooding a channel:
 * at most one message per `minGapMs` per bot, the same kind of event at most once per `sameEventMs`,
 * and at most `perHour` messages per bot per hour.
 */
export class NotifyThrottle {
  private lastAny = new Map<string, number>();
  private lastSame = new Map<string, number>();
  private hourly = new Map<string, number[]>();

  constructor(private minGapMs = 4_000, private sameEventMs = 60_000, private perHour = 30) {}

  allow(botId: string, event: string, now = Date.now()): boolean {
    const any = this.lastAny.get(botId);
    if (any !== undefined && now - any < this.minGapMs) return false;
    const sameKey = `${botId}:${event}`;
    const same = this.lastSame.get(sameKey);
    if (same !== undefined && now - same < this.sameEventMs) return false;
    const recent = (this.hourly.get(botId) || []).filter((t) => now - t < 3_600_000);
    if (recent.length >= this.perHour) {
      this.hourly.set(botId, recent);
      return false;
    }
    recent.push(now);
    this.hourly.set(botId, recent);
    this.lastAny.set(botId, now);
    this.lastSame.set(sameKey, now);
    return true;
  }

  forget(botId: string) {
    this.lastAny.delete(botId);
    this.hourly.delete(botId);
    for (const k of this.lastSame.keys()) if (k.startsWith(`${botId}:`)) this.lastSame.delete(k);
  }
}

// ---- sending ------------------------------------------------------------------------------------
export type SendResult = { ok: true } | { ok: false; error: string };

/** Posts to a Discord webhook. Error messages never contain the URL. */
export async function sendDiscord(
  url: string,
  payload: unknown,
  opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<SendResult> {
  const checked = validateDiscordWebhookUrl(url);
  if (!checked.ok) return { ok: false, error: 'The saved Discord webhook URL is not valid. Save it again.' };
  const doFetch = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 6_000);
  try {
    const res = await doFetch(checked.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      redirect: 'error',
    });
    if (res.ok) return { ok: true };
    if (res.status === 404 || res.status === 401) return { ok: false, error: 'Discord says this webhook no longer exists. Create a new one in your channel settings.' };
    if (res.status === 429) return { ok: false, error: 'Discord is rate limiting this webhook. Try again in a minute.' };
    return { ok: false, error: `Discord answered with HTTP ${res.status}.` };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'AbortError' ? 'Discord did not answer in time.' : 'Could not reach Discord.' };
  } finally {
    clearTimeout(timer);
  }
}

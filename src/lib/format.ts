/** Small formatting helpers shared by the dashboard components. */

/** 3725 -> "1h 2m", 59 -> "59s", 190000 -> "2d 4h". Never returns an empty string. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". Accepts ISO strings or epoch ms. */
export function relativeTime(value: string | number | undefined | null, now = Date.now()): string {
  if (value === undefined || value === null || value === '') return 'never';
  const t = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(t)) return 'never';
  const diff = Math.max(0, Math.round((now - t) / 1000));
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))} min ago`;
  if (diff < 86_400) return `${Math.round(diff / 3600)} h ago`;
  return `${Math.round(diff / 86_400)} d ago`;
}

/** 0.9921 -> "99.2%". null -> an em dash (no data yet). */
export function formatPercent(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const pct = Math.round(v * 100 * 10 ** digits) / 10 ** digits;
  return `${pct.toFixed(pct % 1 === 0 && pct >= 99.95 ? 0 : digits)}%`;
}

/** 0..5 filled bars for a ping in milliseconds (like the Minecraft server list). 0 = no signal. */
export function pingLevel(ms: number | undefined | null, online: boolean): 0 | 1 | 2 | 3 | 4 | 5 {
  if (!online) return 0;
  if (ms === undefined || ms === null || !Number.isFinite(ms) || ms <= 0) return 5; // connected, ping not measured yet
  if (ms < 80) return 5;
  if (ms < 150) return 4;
  if (ms < 300) return 3;
  if (ms < 600) return 2;
  return 1;
}

export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  if (h < 22) return 'Good evening';
  return 'Late night';
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** First name-ish token for greetings: "Nur Alam" -> "Nur", "wing.x@mail.com" -> "wing.x". */
export function firstName(displayName?: string | null, email?: string | null): string {
  const base = (displayName || email || '').trim();
  if (!base) return 'there';
  return (base.includes('@') ? base.split('@')[0] : base.split(/\s+/)[0]).slice(0, 24);
}

/** The browser's time zone, falling back to UTC when it can't be determined. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Escapes nothing: React already escapes text. This only clamps long strings for display. */
export const clamp = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

import type { BotSchedule, ScheduleWindow } from '../types.js';

/**
 * Weekly run windows for bots. This file is pure (no DOM, no Node APIs) and is shared by the server
 * (the scheduler) and the browser (the schedule editor), so both always agree on what "inside a window" means.
 *
 * Rules:
 *  - days are 0 = Sunday ... 6 = Saturday, times are 24h "HH:MM", all evaluated in the schedule's time zone
 *  - a window whose end is earlier than its start runs overnight and belongs to the day it starts on
 *    (Fri 22:00 - 06:00 covers Friday night until Saturday 06:00)
 *  - start and end can never be equal, and a window is at least MIN_WINDOW_MINUTES long
 */

export const MAX_WINDOWS = 7;
export const MIN_WINDOW_MINUTES = 5;
export const DEFAULT_TIMEZONE = 'UTC';

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function parseHM(value: unknown): number | null {
  const m = typeof value === 'string' ? HM.exec(value) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function formatHM(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ---- time zones ---------------------------------------------------------------------------------
const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(timeZone: string): Intl.DateTimeFormat | null {
  if (formatters.has(timeZone)) return formatters.get(timeZone)!;
  let f: Intl.DateTimeFormat | null = null;
  if (typeof timeZone === 'string' && timeZone.length > 0 && timeZone.length <= 64 && /^[A-Za-z0-9_+\-/]+$/.test(timeZone)) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    } catch {
      f = null;
    }
  }
  formatters.set(timeZone, f);
  return f;
}

export function isValidTimeZone(timeZone: unknown): timeZone is string {
  return typeof timeZone === 'string' && formatterFor(timeZone) !== null;
}

/** Weekday (0 = Sunday) and minutes since local midnight for an instant, in the given zone. */
export function zonedParts(date: Date, timeZone: string): { weekday: number; minutes: number } {
  const f = formatterFor(timeZone) ?? formatterFor(DEFAULT_TIMEZONE)!;
  let weekday = 0;
  let hour = 0;
  let minute = 0;
  for (const p of f.formatToParts(date)) {
    if (p.type === 'weekday') weekday = Math.max(0, WEEKDAYS.indexOf(p.value));
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
  }
  return { weekday, minutes: hour * 60 + minute };
}

// ---- evaluation ---------------------------------------------------------------------------------
export function isInWindow(schedule: BotSchedule | null | undefined, at: Date = new Date()): boolean {
  if (!schedule || !schedule.enabled || !Array.isArray(schedule.windows) || schedule.windows.length === 0) return false;
  const { weekday, minutes } = zonedParts(at, schedule.timezone);
  const yesterday = (weekday + 6) % 7;
  for (const w of schedule.windows) {
    const s = parseHM(w.start);
    const e = parseHM(w.end);
    if (s === null || e === null || s === e || !Array.isArray(w.days)) continue;
    if (s < e) {
      if (w.days.includes(weekday) && minutes >= s && minutes < e) return true;
    } else {
      if (w.days.includes(weekday) && minutes >= s) return true; // evening part, starts today
      if (w.days.includes(yesterday) && minutes < e) return true; // after midnight, started yesterday
    }
  }
  return false;
}

/**
 * The next moment the schedule flips between "inside" and "outside" (minute precision), looking up to
 * `horizonDays` ahead. Returns null for disabled / empty schedules or when nothing changes in the horizon
 * (for example a window that covers every day all day).
 */
export function nextTransition(
  schedule: BotSchedule | null | undefined,
  from: Date = new Date(),
  horizonDays = 8
): { at: Date; entering: boolean } | null {
  if (!schedule || !schedule.enabled || !schedule.windows?.length) return null;
  const MINUTE = 60_000;
  const start = Math.floor(from.getTime() / MINUTE) * MINUTE;
  const current = isInWindow(schedule, new Date(start));
  const end = start + horizonDays * 86_400_000;
  const coarse = MIN_WINDOW_MINUTES * MINUTE; // windows are at least this long, so none can be skipped
  let prev = start;
  for (let t = start + coarse; t <= end; t += coarse) {
    if (isInWindow(schedule, new Date(t)) !== current) {
      for (let u = prev + MINUTE; u <= t; u += MINUTE) {
        if (isInWindow(schedule, new Date(u)) !== current) return { at: new Date(u), entering: !current };
      }
      return { at: new Date(t), entering: !current };
    }
    prev = t;
  }
  return null;
}

// ---- validation ---------------------------------------------------------------------------------
export type ScheduleResult = { ok: true; value: BotSchedule } | { ok: false; error: string };

export function normalizeSchedule(input: unknown): ScheduleResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'The schedule must be an object.' };
  const i = input as Record<string, unknown>;
  const enabled = i.enabled === true;
  const timezone = i.timezone === undefined ? DEFAULT_TIMEZONE : i.timezone;
  if (!isValidTimeZone(timezone)) return { ok: false, error: 'Unknown time zone. Use a name like "Asia/Dhaka" or "UTC".' };

  const rawWindows = i.windows === undefined ? [] : i.windows;
  if (!Array.isArray(rawWindows) || rawWindows.length > MAX_WINDOWS) {
    return { ok: false, error: `A schedule can have up to ${MAX_WINDOWS} time windows.` };
  }

  const windows: ScheduleWindow[] = [];
  for (const raw of rawWindows) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Each time window must be an object.' };
    const w = raw as Record<string, unknown>;
    const days = Array.isArray(w.days) ? Array.from(new Set(w.days.map(Number))).sort((a, b) => a - b) : [];
    if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      return { ok: false, error: 'Pick at least one weekday for every time window.' };
    }
    const s = parseHM(w.start);
    const e = parseHM(w.end);
    if (s === null || e === null) return { ok: false, error: 'Times must look like 09:30 (24-hour clock).' };
    if ((e - s + 1440) % 1440 < MIN_WINDOW_MINUTES) {
      return { ok: false, error: `A time window must be at least ${MIN_WINDOW_MINUTES} minutes long, and start and end cannot be the same.` };
    }
    windows.push({ days, start: w.start as string, end: w.end as string });
  }
  if (enabled && windows.length === 0) return { ok: false, error: 'Add at least one time window, or turn the schedule off.' };
  return { ok: true, value: { enabled, timezone, windows } };
}

// ---- display helpers ----------------------------------------------------------------------------
/** "Mon–Fri", "Sat, Sun", "Every day". Weeks read Monday first. */
export function formatDays(days: number[]): string {
  const set = Array.from(new Set(days));
  if (set.length === 7) return 'Every day';
  const order = [1, 2, 3, 4, 5, 6, 0];
  const groups: number[][] = [];
  for (const d of order.filter((d) => set.includes(d))) {
    const last = groups[groups.length - 1];
    if (last && order.indexOf(d) === order.indexOf(last[last.length - 1]) + 1) last.push(d);
    else groups.push([d]);
  }
  return groups
    .map((g) => (g.length >= 3 ? `${WEEKDAYS[g[0]]}–${WEEKDAYS[g[g.length - 1]]}` : g.map((d) => WEEKDAYS[d]).join(', ')))
    .join(', ');
}

export function describeWindow(w: ScheduleWindow): string {
  const overnight = (parseHM(w.end) ?? 0) < (parseHM(w.start) ?? 0);
  return `${formatDays(w.days)} ${w.start}–${w.end}${overnight ? ' (overnight)' : ''}`;
}

export const WEEKDAY_NAMES = WEEKDAYS;

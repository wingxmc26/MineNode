import type { BotConnectionStatus, BotProfile, BotStatsSummary } from '../../types.js';
import { nextTransition } from '../../lib/schedule.js';

export type Group = 'running' | 'attention' | 'stopped';
export type Filter = 'all' | Group;
export type SortKey = 'status' | 'name' | 'availability';
export type ViewMode = 'list' | 'grid';

export function groupOf(status: BotConnectionStatus | undefined): Group {
  if (status === 'online' || status === 'connecting' || status === 'reconnecting') return 'running';
  if (status === 'error' || status === 'kicked') return 'attention';
  return 'stopped';
}

const ORDER: Record<Group, number> = { attention: 0, running: 1, stopped: 2 };

/** Search + status filter + sort. Problems float to the top because that is what needs a person. */
export function arrangeFleet(
  profiles: BotProfile[],
  status: (id: string) => BotConnectionStatus | undefined,
  stats: Record<string, BotStatsSummary>,
  opts: { query: string; filter: Filter; sort: SortKey }
): BotProfile[] {
  const q = opts.query.trim().toLowerCase();
  const list = profiles.filter((p) => {
    if (opts.filter !== 'all' && groupOf(status(p.id)) !== opts.filter) return false;
    if (!q) return true;
    return `${p.name} ${p.botUsername} ${p.serverHost}`.toLowerCase().includes(q);
  });
  const byName = (a: BotProfile, b: BotProfile) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  return list.sort((a, b) => {
    if (opts.sort === 'name') return byName(a, b);
    if (opts.sort === 'availability') {
      const av = stats[a.id]?.availability24h ?? -1;
      const bv = stats[b.id]?.availability24h ?? -1;
      return av - bv || byName(a, b); // least available first: those need a look
    }
    return ORDER[groupOf(status(a.id))] - ORDER[groupOf(status(b.id))] || byName(a, b);
  });
}

export function countGroups(profiles: BotProfile[], status: (id: string) => BotConnectionStatus | undefined) {
  const counts = { running: 0, attention: 0, stopped: 0 };
  for (const p of profiles) counts[groupOf(status(p.id))]++;
  return counts;
}

/** Mean of the per-bot 30-minute cells, ignoring bots without data. Null where nobody has data. */
export function fleetRibbon(stats: BotStatsSummary[]): Array<number | null> {
  const cells = 48;
  return Array.from({ length: cells }, (_, i) => {
    const vals = stats.map((s) => s.ribbon[i]).filter((v): v is number => typeof v === 'number');
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  });
}

export function fleetAvailability(stats: BotStatsSummary[]): number | null {
  const vals = stats.map((s) => s.availability24h).filter((v): v is number => typeof v === 'number');
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** "Starts Mon 09:00" / "Stops today 18:00" for bots on a schedule, in the schedule's own time zone. */
export function scheduleNote(p: BotProfile, now = new Date()): string | null {
  const s = p.schedule;
  if (!s?.enabled || !s.windows.length) return null;
  const next = nextTransition(s, now, 8);
  if (!next) return 'Scheduled';
  let when: string;
  try {
    const sameDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: s.timezone });
    const day = sameDay(next.at) === sameDay(now) ? 'today' : next.at.toLocaleDateString([], { weekday: 'short', timeZone: s.timezone });
    const time = next.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: s.timezone });
    when = `${day} ${time}`;
  } catch {
    when = next.at.toLocaleString();
  }
  return `${next.entering ? 'Starts' : 'Stops'} ${when}`;
}

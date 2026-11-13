import { isInWindow } from '../src/lib/schedule.ts';
import type { BotSchedule } from '../src/types.js';

export interface ScheduledProfile {
  id: string;
  userId: string;
  name: string;
  schedule: BotSchedule;
}

export interface SchedulerDeps {
  /** Start the bot. Resolves to an error message when it could not be started. */
  start(p: ScheduledProfile): Promise<{ ok: true } | { ok: false; error: string }>;
  stop(p: ScheduledProfile): void;
  /** True while the bot is online, connecting or waiting to reconnect. */
  isActive(profileId: string): boolean;
  /** Called for things the owner should see in their activity feed. */
  note?(p: ScheduledProfile, action: string, details: string, level: 'info' | 'success' | 'warning' | 'error'): void;
  now?: () => Date;
}

const MAX_RETRIES = 5;

/**
 * Starts and stops bots at their weekly window boundaries.
 *
 *  - When a window opens the bot is started; when it closes the bot is stopped.
 *  - Between boundaries the owner stays in control: stopping a bot inside a window keeps it stopped until the
 *    next window opens.
 *  - After a server restart, or when a schedule is created or changed, a bot that is *inside* a window but not
 *    running is started (catch-up). Nothing is ever stopped by a catch-up.
 *  - If starting fails (capacity, limits, maintenance, network) it is retried on the next few ticks.
 */
export class BotScheduler {
  private tracked = new Map<string, ScheduledProfile>();
  private lastInside = new Map<string, boolean>();
  private retries = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(private deps: SchedulerDeps) {}

  /** Add, update or (when the schedule is off) remove a profile. */
  set(p: ScheduledProfile | null, id: string) {
    if (!p || !p.schedule?.enabled) { this.remove(id); return; }
    const before = this.tracked.get(id);
    this.tracked.set(id, p);
    if (!before || JSON.stringify(before.schedule) !== JSON.stringify(p.schedule)) {
      this.lastInside.delete(id); // evaluate from scratch (catch-up)
      this.retries.delete(id);
    }
  }

  remove(id: string) {
    this.tracked.delete(id);
    this.lastInside.delete(id);
    this.retries.delete(id);
  }

  size() { return this.tracked.size; }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = this.deps.now ? this.deps.now() : new Date();
      for (const p of Array.from(this.tracked.values())) {
        const inside = isInWindow(p.schedule, now);
        const prev = this.lastInside.get(p.id);
        this.lastInside.set(p.id, inside);

        if (prev === undefined) {
          if (inside && !this.deps.isActive(p.id)) await this.startOne(p, 'The schedule says this bot should be running now.');
          continue;
        }
        if (inside && !prev) {
          this.retries.delete(p.id);
          if (!this.deps.isActive(p.id)) await this.startOne(p, 'Its schedule window opened.');
        } else if (!inside && prev) {
          this.retries.delete(p.id);
          if (this.deps.isActive(p.id)) {
            this.deps.stop(p);
            this.deps.note?.(p, 'Schedule: stopped', `${p.name} was stopped because its schedule window closed.`, 'info');
          }
        } else if (inside && this.retries.has(p.id) && !this.deps.isActive(p.id)) {
          await this.startOne(p, 'Retrying the scheduled start.');
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  private async startOne(p: ScheduledProfile, why: string) {
    const attempts = (this.retries.get(p.id) ?? 0) + 1;
    const r = await this.deps.start(p);
    if (r.ok) {
      this.retries.delete(p.id);
      this.deps.note?.(p, 'Schedule: started', `${p.name} was started. ${why}`, 'success');
      return;
    }
    if (attempts >= MAX_RETRIES) {
      this.retries.delete(p.id);
      this.deps.note?.(p, 'Schedule: start failed', `${p.name} could not be started after ${attempts} tries: ${r.error}`, 'error');
    } else {
      this.retries.set(p.id, attempts);
      if (attempts === 1) this.deps.note?.(p, 'Schedule: start delayed', `${p.name} could not be started yet (${r.error}). Trying again shortly.`, 'warning');
    }
  }

  start(intervalMs = 30_000) {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

import React, { useMemo } from 'react';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import { Switch } from '../ui/Switch.js';
import { browserTimeZone } from '../../lib/format.js';
import { describeWindow, isInWindow, MAX_WINDOWS, nextTransition } from '../../lib/schedule.js';
import type { BotSchedule, ScheduleWindow } from '../../types.js';

// Weeks read Monday first; values follow JS getDay() (0 = Sunday).
const DAYS: Array<{ value: number; short: string; long: string }> = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 0, short: 'Sun', long: 'Sunday' },
];

const PRESETS: Array<{ label: string; window: ScheduleWindow }> = [
  { label: 'Every night, 22:00 to 06:00', window: { days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', end: '06:00' } },
  { label: 'Weekdays, 09:00 to 18:00', window: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' } },
  { label: 'Weekends, 10:00 to 22:00', window: { days: [6, 0], start: '10:00', end: '22:00' } },
];

function timeZones(current: string): string[] {
  let list: string[] = [];
  try { list = (Intl as any).supportedValuesOf?.('timeZone') ?? []; } catch { /* older browsers */ }
  const base = list.length ? list : ['UTC', 'Asia/Dhaka', 'Asia/Kolkata', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney'];
  const set = new Set(['UTC', browserTimeZone(), current, ...base]);
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function formatInstant(d: Date, timeZone: string): string {
  try {
    return d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  } catch {
    return d.toLocaleString();
  }
}

/** Weekly run windows. The bot is started and stopped by the platform at the window edges. */
export function SchedulePanel({ schedule, onChange }: { schedule: BotSchedule; onChange: (s: BotSchedule) => void }) {
  const zones = useMemo(() => timeZones(schedule.timezone), [schedule.timezone]);
  const set = (patch: Partial<BotSchedule>) => onChange({ ...schedule, ...patch });
  const setWindow = (i: number, patch: Partial<ScheduleWindow>) =>
    set({ windows: schedule.windows.map((w, idx) => (idx === i ? { ...w, ...patch } : w)) });
  const addWindow = (w: ScheduleWindow) =>
    set({ windows: [...schedule.windows, { ...w, days: [...w.days] }].slice(0, MAX_WINDOWS), enabled: true });
  const toggleDay = (i: number, day: number) => {
    const w = schedule.windows[i];
    const days = w.days.includes(day) ? w.days.filter((d) => d !== day) : [...w.days, day];
    setWindow(i, { days });
  };

  const preview = useMemo(() => {
    if (!schedule.enabled || schedule.windows.length === 0) return null;
    const now = new Date();
    const inside = isInWindow(schedule, now);
    const next = nextTransition(schedule, now);
    if (!next) return inside ? 'The bot is inside a window and the windows never end, so it keeps running.' : null;
    return `${inside ? 'Inside a window now.' : 'Outside a window now.'} ${next.entering ? 'Starts' : 'Stops'} ${formatInstant(next.at, schedule.timezone)} (${schedule.timezone}).`;
  }, [schedule]);

  const full = schedule.windows.length >= MAX_WINDOWS;

  return (
    <div className="space-y-5 px-5 py-5">
      <Switch
        icon={<CalendarClock className="h-4 w-4" />}
        checked={schedule.enabled}
        onChange={(v) => set({ enabled: v })}
        label="Run only at set times"
        description="The bot starts when a window opens and stops when it closes. If you stop it yourself inside a window, it stays stopped until the next one."
      />

      {schedule.enabled && (
        <>
          <label className="field max-w-sm">
            <span className="field-label">Time zone</span>
            <select className="select" value={schedule.timezone} onChange={(e) => set({ timezone: e.target.value })}>
              {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
            </select>
            <span className="field-hint">Window times use this zone, so the schedule follows daylight saving changes.</span>
          </label>

          <div className="space-y-3">
            {schedule.windows.length === 0 && (
              <p className="rounded-xl border border-dashed border-edge-2 px-4 py-5 text-[13px] text-ink-3">
                No time windows yet. Pick one of the shortcuts below, or add your own.
              </p>
            )}
            {schedule.windows.map((w, i) => (
              <fieldset key={i} className="rounded-xl border border-edge bg-ground/50 p-4">
                <legend className="px-1 text-[13px] font-semibold text-ink-2">Window {i + 1}</legend>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Days for window ${i + 1}`}>
                  {DAYS.map((d) => {
                    const on = w.days.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        aria-pressed={on}
                        aria-label={d.long}
                        onClick={() => toggleDay(i, d.value)}
                        className={`h-8 min-w-[2.9rem] rounded-lg border px-2 text-[13px] font-semibold transition-colors ${on ? 'border-go/50 bg-go/15 text-go' : 'border-edge-2 text-ink-3 hover:bg-surface-2 hover:text-ink'}`}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <label className="field">
                    <span className="field-label">From</span>
                    <input className="input w-32 tabular-nums" type="time" value={w.start} onChange={(e) => setWindow(i, { start: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="field-label">Until</span>
                    <input className="input w-32 tabular-nums" type="time" value={w.end} onChange={(e) => setWindow(i, { end: e.target.value })} />
                  </label>
                  <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={() => set({ windows: schedule.windows.filter((_, idx) => idx !== i) })} aria-label={`Remove window ${i + 1}`}>
                    <Trash2 className="h-4 w-4" /> Remove
                  </button>
                </div>
                {w.days.length > 0 && w.start && w.end && <p className="mt-2 text-[13px] text-ink-3">{describeWindow(w)}</p>}
              </fieldset>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-secondary btn-sm" disabled={full} onClick={() => addWindow({ days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' })}>
              <Plus className="h-4 w-4" /> Add time window
            </button>
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className="chip" disabled={full} onClick={() => addWindow(p.window)}>
                {p.label}
              </button>
            ))}
          </div>
          {full && <p className="text-[13px] text-ink-3">A schedule can have up to {MAX_WINDOWS} windows.</p>}

          {preview && (
            <p role="status" className="rounded-xl border border-info/25 bg-info/10 px-4 py-3 text-[13px] text-ink">
              {preview}
            </p>
          )}
        </>
      )}
    </div>
  );
}

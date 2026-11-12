import React, { useEffect, useState } from 'react';
import { CalendarClock, Check, Copy, ExternalLink, Play, RotateCw, Square, Terminal, TriangleAlert } from 'lucide-react';
import { Ribbon, DailyBars } from '../ui/Ribbon.js';
import { SignalBars, StatusPill, statusMeta } from '../ui/Status.js';
import { describeWindow } from '../../lib/schedule.js';
import { formatDuration, formatPercent, relativeTime } from '../../lib/format.js';
import type { BotLiveState, BotProfile, BotStatsSummary } from '../../types.js';
import type { DraftTab } from './draft.js';

interface Props {
  profile: BotProfile;
  live?: BotLiveState;
  stats?: BotStatsSummary;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onConsole: () => void;
  onGoto: (tab: DraftTab) => void;
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] text-ink-3">{label}</div>
      <div className="mt-0.5 truncate text-lg font-semibold tabular-nums text-ink">{value}</div>
      {sub && <div className="truncate text-[12px] text-ink-3">{sub}</div>}
    </div>
  );
}

function DeviceCode({ code }: { code: NonNullable<BotLiveState['msaCode']> }) {
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const minutes = Math.max(0, Math.round((code.expiresAt - now) / 60_000));
  const safeLink = /^https:\/\//i.test(code.verificationUri) ? code.verificationUri : 'https://www.microsoft.com/link';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.userCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked: the code is selectable text */ }
  };

  return (
    <div className="rounded-xl border border-info/30 bg-info/10 p-4">
      <h3 className="text-sm font-semibold text-ink">Sign in with Microsoft</h3>
      <p className="mt-1 text-[13px] text-ink-2">
        Open the link below, enter this code and approve the sign-in. The bot continues by itself afterwards.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <code className="select-all rounded-lg border border-edge-2 bg-ground px-4 py-2 font-mono text-xl font-semibold tracking-[0.2em] text-ink">{code.userCode}</code>
        <button type="button" onClick={copy} className="btn btn-secondary btn-sm">
          {copied ? <Check className="h-4 w-4 text-go" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy code'}
        </button>
        <a href={safeLink} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
          Open sign-in page <ExternalLink className="h-4 w-4" />
        </a>
      </div>
      <p className="mt-2 text-[12px] text-ink-3">{minutes > 0 ? `The code works for about ${minutes} more ${minutes === 1 ? 'minute' : 'minutes'}.` : 'The code has expired. Restart the bot to get a new one.'}</p>
    </div>
  );
}

/** What is happening with this bot right now, and how it has done lately. */
export function OverviewPanel({ profile, live, stats, busy, onStart, onStop, onRestart, onConsole, onGoto }: Props) {
  const status = live?.status;
  const meta = statusMeta(status);
  const online = status === 'online';
  const hasRibbon = !!stats && stats.ribbon.some((c) => c !== null);
  const schedule = profile.schedule;

  return (
    <div className="space-y-6 px-5 py-5">
      <div className="flex flex-wrap items-center gap-2">
        {meta.active ? (
          <button type="button" className="btn btn-danger" onClick={onStop} disabled={busy}><Square className="h-4 w-4" /> Stop</button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onStart} disabled={busy}><Play className="h-4 w-4" /> Start</button>
        )}
        <button type="button" className="btn btn-secondary" onClick={onRestart} disabled={busy || !meta.active}><RotateCw className="h-4 w-4" /> Restart</button>
        <button type="button" className="btn btn-secondary" onClick={onConsole}><Terminal className="h-4 w-4" /> Open console</button>
        <span className="ml-auto"><StatusPill status={status} /></span>
      </div>

      {live?.msaCode && <DeviceCode code={live.msaCode} />}

      {status === 'error' && live?.errorMessage && (
        <div role="alert" className="flex gap-3 rounded-xl border border-stop/30 bg-stop/10 p-4">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-stop" />
          <div className="min-w-0 text-[13px]">
            <p className="font-semibold text-ink">The connection failed</p>
            <p className="mt-1 break-words text-ink-2">{live.errorMessage}</p>
            <button type="button" className="mt-2 font-semibold text-info hover:underline" onClick={() => onGoto('settings')}>Check the server settings</button>
          </div>
        </div>
      )}

      {status === 'kicked' && live?.kickInfo && (
        <div role="status" className="flex gap-3 rounded-xl border border-warn/30 bg-warn/10 p-4">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <div className="min-w-0 text-[13px]">
            <p className="font-semibold text-ink">The server kicked the bot</p>
            <p className="mt-1 break-words text-ink-2">{live.kickInfo.reason || 'No reason was given.'}</p>
            {live.gracePeriodActive && live.graceRemainingMs ? (
              <p className="mt-1 text-ink-3">It waits {Math.ceil(live.graceRemainingMs / 1000)} s before trying again.</p>
            ) : null}
          </div>
        </div>
      )}

      <section aria-label="Live state">
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Stat label="Connected for" value={online ? formatDuration(live?.uptime ?? 0) : '—'} />
          <Stat
            label="Ping"
            value={
              <span className="inline-flex items-center gap-2">
                <SignalBars ping={live?.ping} online={online} />
                {online && live?.ping ? `${live.ping} ms` : '—'}
              </span>
            }
          />
          <Stat label="Health" value={online ? `${Math.round(live?.health ?? 0)} / ${live?.maxHealth ?? 20}` : '—'} />
          <Stat label="Food" value={online ? `${Math.round(live?.food ?? 0)} / 20` : '—'} />
        </div>
        {online && live?.coordinates && (
          <p className="mt-4 font-mono text-[13px] text-ink-2">
            {Math.round(live.coordinates.x)}, {Math.round(live.coordinates.y)}, {Math.round(live.coordinates.z)}
            {live.dimension ? <span className="font-sans text-ink-3"> in {live.dimension.replace(/^minecraft:/, '').replace(/_/g, ' ')}</span> : null}
          </p>
        )}
      </section>

      <section aria-label="Availability" className="rounded-xl border border-edge bg-ground/50 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-ink">Last 24 hours</h3>
          <span className="text-sm tabular-nums text-ink-2">
            <span className="font-semibold text-ink">{formatPercent(stats?.availability24h ?? null)}</span> online
          </span>
        </div>
        {hasRibbon ? (
          <>
            <Ribbon cells={stats!.ribbon} height={28} className="mt-3" summary={`Online ${formatPercent(stats!.availability24h)} of the last 24 hours`} />
            <div className="mt-1.5 flex justify-between text-[12px] text-ink-3"><span>24 h ago</span><span>Now</span></div>
          </>
        ) : (
          <p className="mt-2 text-[13px] text-ink-3">Nothing recorded yet. The timeline fills in once the bot has been online for a while.</p>
        )}
        {stats && stats.daily.some((d) => d !== null) && (
          <div className="mt-5">
            <h4 className="mb-2 text-[13px] font-semibold text-ink-2">Last 7 days</h4>
            <DailyBars values={stats.daily} />
          </div>
        )}
      </section>

      {stats && (
        <section aria-label="Totals" className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <Stat label="Sessions" value={stats.sessions} sub={stats.lastOnlineAt ? `Last joined ${relativeTime(stats.lastOnlineAt)}` : 'No session yet'} />
          <Stat label="Time online" value={formatDuration(stats.totalUptimeSec)} sub="Last 14 days" />
          <Stat label="Reconnects" value={stats.reconnects} />
          <Stat label="Kicks" value={stats.kicks} />
          <Stat label="Errors" value={stats.errors} />
          <Stat label="Last offline" value={stats.lastOfflineAt ? relativeTime(stats.lastOfflineAt) : '—'} />
        </section>
      )}

      <section aria-label="Schedule" className="flex items-start gap-3 rounded-xl border border-edge p-4">
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" />
        <div className="min-w-0 flex-1 text-[13px]">
          {schedule?.enabled && schedule.windows.length > 0 ? (
            <>
              <p className="font-semibold text-ink">Runs on a schedule ({schedule.timezone})</p>
              <ul className="mt-1 space-y-0.5 text-ink-2">{schedule.windows.map((w, i) => <li key={i}>{describeWindow(w)}</li>)}</ul>
            </>
          ) : (
            <p className="text-ink-2">Runs until you stop it. Add a schedule if it should only be online at certain times.</p>
          )}
        </div>
        <button type="button" className="shrink-0 text-[13px] font-semibold text-info hover:underline" onClick={() => onGoto('schedule')}>
          {schedule?.enabled ? 'Edit' : 'Set up'}
        </button>
      </section>
    </div>
  );
}

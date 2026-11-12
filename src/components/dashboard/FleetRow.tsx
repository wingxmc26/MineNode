import React, { useEffect, useRef, useState } from 'react';
import { Bell, CalendarClock, Copy, MoreHorizontal, Play, RotateCw, Settings2, Square, Terminal, Trash2 } from 'lucide-react';
import { PixelAvatar } from '../ui/PixelAvatar.js';
import { Ribbon } from '../ui/Ribbon.js';
import { SignalBars, StatusPill, statusMeta, toneText } from '../ui/Status.js';
import { formatDuration, formatPercent } from '../../lib/format.js';
import type { BotLiveState, BotProfile, BotStatsSummary } from '../../types.js';
import type { DrawerTab } from './BotDrawer.js';
import { scheduleNote } from './fleet.js';

export interface RowActions {
  open: (id: string, tab?: DrawerTab) => void;
  start: (p: BotProfile) => void;
  stop: (p: BotProfile) => void;
  restart: (p: BotProfile) => void;
  console: (p: BotProfile) => void;
  duplicate: (p: BotProfile) => void;
  remove: (p: BotProfile) => void;
}

interface Props {
  profile: BotProfile;
  live?: BotLiveState;
  stats?: BotStatsSummary;
  busy: boolean;
  actions: RowActions;
  variant: 'row' | 'card';
}

function RowMenu({ profile, actions, active }: { profile: BotProfile; actions: RowActions; active: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector<HTMLElement>('button')?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const item = (icon: React.ReactNode, label: string, fn: () => void, danger = false, disabled = false) => (
    <button
      role="menuitem"
      type="button"
      disabled={disabled}
      onClick={() => { setOpen(false); fn(); }}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm disabled:opacity-40 ${danger ? 'text-stop hover:bg-stop/10' : 'text-ink-2 hover:bg-surface-3 hover:text-ink'}`}
    >
      {icon} {label}
    </button>
  );

  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for ${profile.name}`} onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-52 animate-pop-in rounded-xl border border-edge-2 bg-surface-2 p-1 shadow-xl shadow-black/40">
          {item(<Settings2 className="h-4 w-4" />, 'Settings', () => actions.open(profile.id, 'settings'))}
          {item(<CalendarClock className="h-4 w-4" />, 'Schedule', () => actions.open(profile.id, 'schedule'))}
          {item(<Bell className="h-4 w-4" />, 'Alerts', () => actions.open(profile.id, 'alerts'))}
          {item(<RotateCw className="h-4 w-4" />, 'Restart', () => actions.restart(profile), false, !active)}
          {item(<Copy className="h-4 w-4" />, 'Duplicate', () => actions.duplicate(profile))}
          <div className="my-1 h-px bg-edge" />
          {item(<Trash2 className="h-4 w-4" />, 'Delete', () => actions.remove(profile), true)}
        </div>
      )}
    </div>
  );
}

/** One line under the status: the thing a person would otherwise have to open the bot to learn. */
function Detail({ profile, live }: { profile: BotProfile; live?: BotLiveState }) {
  const status = live?.status;
  const note = scheduleNote(profile);
  if (status === 'online') {
    return (
      <span className="flex items-center gap-2 whitespace-nowrap text-[13px] text-ink-3">
        <SignalBars ping={live?.ping} online />
        <span className="tabular-nums">{live?.ping ? `${live.ping} ms` : 'Connected'}</span>
        <span className="tabular-nums">for {formatDuration(live?.uptime ?? 0)}</span>
      </span>
    );
  }
  if (status === 'error' && live?.errorMessage) return <span className={`line-clamp-1 text-[13px] ${toneText.stop}`}>{live.errorMessage}</span>;
  if (status === 'kicked') return <span className={`line-clamp-1 text-[13px] ${toneText.warn}`}>{live?.kickInfo?.reason || 'Removed by the server'}</span>;
  if (live?.msaCode) return <span className="text-[13px] text-info">Waiting for Microsoft sign-in</span>;
  if (note) return <span className="flex items-center gap-1.5 text-[13px] text-ink-3"><CalendarClock className="h-3.5 w-3.5" />{note}</span>;
  return <span className="text-[13px] text-ink-3">{status === 'connecting' || status === 'reconnecting' ? 'Joining the server' : 'Not running'}</span>;
}

export function FleetRow({ profile: p, live, stats, busy, actions, variant }: Props) {
  const status = live?.status;
  const meta = statusMeta(status);
  const address = `${p.serverHost}:${p.serverPort || 25565}`;
  const hasRibbon = !!stats && stats.ribbon.some((c) => c !== null);

  const toggle = (
    <button
      type="button"
      className={`btn btn-sm ${meta.active ? 'btn-secondary' : 'btn-primary'}`}
      disabled={busy}
      onClick={(e) => { e.stopPropagation(); meta.active ? actions.stop(p) : actions.start(p); }}
      aria-label={`${meta.active ? 'Stop' : 'Start'} ${p.name}`}
    >
      {busy ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : meta.active ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{meta.active ? 'Stop' : 'Start'}</span>
    </button>
  );
  const consoleBtn = (
    <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Open console for ${p.name}`} onClick={(e) => { e.stopPropagation(); actions.console(p); }}>
      <Terminal className="h-4 w-4" />
    </button>
  );

  const identity = (
    <div className="flex min-w-0 items-center gap-3">
      <PixelAvatar name={p.botUsername} size={variant === 'card' ? 44 : 40} />
      <div className="min-w-0">
        <button type="button" onClick={(e) => { e.stopPropagation(); actions.open(p.id); }} className="block max-w-full truncate text-left text-[15px] font-semibold text-ink hover:underline">
          {p.name}
        </button>
        <div className="truncate font-mono text-[13px] text-ink-3" title={address}>{address}</div>
      </div>
    </div>
  );

  const availability = (
    <div className="flex min-w-0 items-center gap-3">
      {hasRibbon ? (
        <Ribbon cells={stats!.ribbon} height={20} className="min-w-0 flex-1" summary={`${p.name} online ${formatPercent(stats!.availability24h)} of the last 24 hours`} />
      ) : (
        <span className="min-w-0 flex-1 text-[13px] text-ink-3">No history yet</span>
      )}
      <span className="w-12 shrink-0 text-right text-[13px] tabular-nums text-ink-2">{formatPercent(stats?.availability24h ?? null, 0)}</span>
    </div>
  );

  if (variant === 'card') {
    return (
      <div onClick={() => actions.open(p.id)} className="panel flex cursor-pointer flex-col gap-4 p-4 transition-colors hover:border-edge-2">
        <div className="flex items-start justify-between gap-2">
          {identity}
          <RowMenu profile={p} actions={actions} active={meta.active} />
        </div>
        <div className="space-y-1">
          <StatusPill status={status} />
          <div><Detail profile={p} live={live} /></div>
        </div>
        {availability}
        <div className="mt-auto flex items-center justify-between gap-2">{toggle}{consoleBtn}</div>
      </div>
    );
  }

  return (
    <div
      onClick={() => actions.open(p.id)}
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 border-b border-edge px-4 py-3.5 transition-colors last:border-b-0 hover:bg-surface-2/60 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto]"
    >
      {identity}
      <div className="row-start-1 col-start-2 flex items-center gap-1 md:hidden" onClick={(e) => e.stopPropagation()}>
        {toggle}{consoleBtn}<RowMenu profile={p} actions={actions} active={meta.active} />
      </div>
      <div className="col-span-2 flex min-w-0 flex-col gap-0.5 md:col-span-1 md:col-start-2 md:row-start-1">
        <StatusPill status={status} />
        <Detail profile={p} live={live} />
      </div>
      <div className="col-span-2 md:col-span-1 md:col-start-3 md:row-start-1">{availability}</div>
      <div className="hidden items-center gap-1 md:col-start-4 md:row-start-1 md:flex" onClick={(e) => e.stopPropagation()}>
        {toggle}{consoleBtn}<RowMenu profile={p} actions={actions} active={meta.active} />
      </div>
    </div>
  );
}

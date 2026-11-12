import React from 'react';
import { Check, Plus } from 'lucide-react';
import { BrandMark } from '../shell/BrandMark.js';

/** First-run screen: the one thing to do is add a bot. */
export function EmptyFleet({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="panel flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-5 grid grid-cols-5 gap-[3px]" aria-hidden="true">
        {[0,1,1,1,0, 1,0,0,0,1, 1,2,1,2,1, 1,0,0,0,1, 0,1,1,1,0].map((v, i) => (
          <span key={i} className={`h-3 w-3 rounded-[2px] ${v === 1 ? 'bg-edge-2' : v === 2 ? 'bg-go' : 'bg-transparent'}`} />
        ))}
      </div>
      <h2 className="font-pixel text-2xl font-bold text-ink">No bots yet</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-2">
        A bot joins your Minecraft Java server like a player and stays there, even when you are offline. Add the server address and a name to get the first one running.
      </p>
      <button type="button" className="btn btn-primary btn-lg mt-6" onClick={onCreate}>
        <Plus className="h-5 w-5" /> Add your first bot
      </button>
    </section>
  );
}

export interface ChecklistState {
  created: boolean;
  started: boolean;
  scheduled: boolean;
  alerts: boolean;
}

/** Shown beside the list until each useful setup step has been done once. Disappears when all four are done. */
export function SetupChecklist({ state, onCreate, onOpenFirst }: { state: ChecklistState; onCreate: () => void; onOpenFirst: (tab: 'overview' | 'schedule' | 'alerts') => void }) {
  const steps: Array<{ done: boolean; label: string; hint: string; action?: () => void; cta: string; needsBot?: boolean }> = [
    { done: state.created, label: 'Add a bot', hint: 'Server address and an in-game name.', action: onCreate, cta: 'Add bot' },
    { done: state.started, label: 'Start it', hint: 'Watch it join from the overview.', action: () => onOpenFirst('overview'), cta: 'Open', needsBot: true },
    { done: state.scheduled, label: 'Choose when it runs', hint: 'Optional. Keep it online only at set hours.', action: () => onOpenFirst('schedule'), cta: 'Set up', needsBot: true },
    { done: state.alerts, label: 'Get Discord alerts', hint: 'Optional. Hear about kicks and outages.', action: () => onOpenFirst('alerts'), cta: 'Set up', needsBot: true },
  ];
  if (steps.every((s) => s.done)) return null;
  const done = steps.filter((s) => s.done).length;

  return (
    <section aria-label="Getting set up" className="panel">
      <div className="flex items-center gap-3 border-b border-edge px-4 py-3">
        <BrandMark size={22} />
        <h2 className="flex-1 text-sm font-semibold text-ink">Getting set up</h2>
        <span className="text-[13px] tabular-nums text-ink-3">{done} of {steps.length}</span>
      </div>
      <ul className="divide-y divide-edge">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start gap-3 px-4 py-3">
            <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${s.done ? 'border-go bg-go text-[#04140d]' : 'border-edge-2'}`}>
              {s.done && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`text-[13px] font-semibold ${s.done ? 'text-ink-3 line-through' : 'text-ink'}`}>{s.label}</div>
              {!s.done && <div className="text-[13px] text-ink-3">{s.hint}</div>}
            </div>
            {!s.done && s.action && (!s.needsBot || state.created) ? (
              <button type="button" className="shrink-0 text-[13px] font-semibold text-info hover:underline" onClick={s.action}>{s.cta}</button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

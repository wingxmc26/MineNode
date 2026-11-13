import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { BotProfile, BotStatsSummary } from '../../types.js';

const KEY = 'mn.setupDismissed';
const readDismissed = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

interface Step { id: string; done: boolean; title: string; hint: string; action: string; run: () => void }

/** Getting-started list that disappears once everything is done (or when dismissed). */
export function SetupChecklist({
  profiles, stats, onNew, onOpen,
}: {
  profiles: BotProfile[];
  stats: Record<string, BotStatsSummary>;
  onNew: () => void;
  onOpen: (id: string, tab: 'overview' | 'schedule' | 'alerts') => void;
}) {
  const [dismissed, setDismissed] = useState(readDismissed);
  const first = profiles[0];

  const steps: Step[] = [
    { id: 'create', done: profiles.length > 0, title: 'Create a bot', hint: 'Give it a server address and a name.', action: 'New bot', run: onNew },
    { id: 'start', done: profiles.some((p) => (stats[p.id]?.sessions ?? 0) > 0), title: 'Start it once', hint: 'Check that it joins your server.', action: 'Open bot', run: () => first && onOpen(first.id, 'overview') },
    { id: 'alerts', done: profiles.some((p) => p.hasDiscordWebhook && p.notifications?.discordEnabled), title: 'Get Discord alerts', hint: 'Hear about kicks and crashes without checking the site.', action: 'Set up', run: () => first && onOpen(first.id, 'alerts') },
    { id: 'schedule', done: profiles.some((p) => p.schedule?.enabled), title: 'Add a schedule', hint: 'Only run the bot at the times you pick.', action: 'Set up', run: () => first && onOpen(first.id, 'schedule') },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  if (dismissed || doneCount === steps.length) return null;

  const dismiss = () => { setDismissed(true); try { localStorage.setItem(KEY, '1'); } catch { /* private mode */ } };

  return (
    <section aria-label="Getting started" className="panel">
      <div className="flex items-center justify-between border-b border-edge px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Getting started <span className="font-normal text-ink-3">{doneCount} of {steps.length} done</span></h2>
        <button type="button" onClick={dismiss} className="btn btn-ghost btn-icon btn-sm -mr-2" aria-label="Hide getting started"><X className="h-4 w-4" /></button>
      </div>
      <ul className="divide-y divide-edge">
        {steps.map((s) => (
          <li key={s.id} className="flex items-start gap-3 px-4 py-3">
            <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${s.done ? 'border-go bg-go text-[#04140d]' : 'border-edge-2'}`}>
              {s.done && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`text-sm font-semibold ${s.done ? 'text-ink-3 line-through decoration-edge-2' : 'text-ink'}`}>{s.title}<span className="sr-only">{s.done ? ' (done)' : ''}</span></div>
              {!s.done && <div className="text-[13px] text-ink-3">{s.hint}</div>}
            </div>
            {!s.done && (s.id === 'create' || first) && (
              <button type="button" className="shrink-0 text-[13px] font-semibold text-info hover:underline" onClick={s.run}>{s.action}</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

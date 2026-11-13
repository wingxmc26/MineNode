import React from 'react';
import { Ribbon } from '../ui/Ribbon.js';
import { SlotMeter } from '../shell/AppShell.js';
import { formatPercent, plural } from '../../lib/format.js';
import type { BotStatsSummary } from '../../types.js';
import { fleetAvailability, fleetRibbon } from './fleet.js';

interface Props {
  total: number;
  counts: { running: number; attention: number; stopped: number };
  stats: BotStatsSummary[];
}

const SEG = { running: 'bg-go', attention: 'bg-warn', stopped: 'bg-edge-2' } as const;

/** The whole fleet at a glance: how many are up, which need attention, and how the last day went. */
export function FleetStrip({ total, counts, stats }: Props) {
  const avail = fleetAvailability(stats);
  const cells = fleetRibbon(stats);
  const hasData = cells.some((c) => c !== null);
  const segments = [
    ...Array<'running'>(counts.running).fill('running'),
    ...Array<'attention'>(counts.attention).fill('attention'),
    ...Array<'stopped'>(counts.stopped).fill('stopped'),
  ];

  return (
    <section aria-label="Fleet summary" className="panel grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-center">
      <div className="min-w-0">
        <div className="flex items-end gap-3">
          <span className="font-pixel text-5xl font-bold leading-none tabular-nums text-ink">{counts.running}</span>
          <span className="pb-1 text-sm text-ink-2">of {plural(total, 'bot')} running</span>
        </div>
        <div
          className="mt-4 flex h-2.5 gap-[3px]"
          role="img"
          aria-label={`${counts.running} running, ${counts.attention} need attention, ${counts.stopped} stopped`}
        >
          {segments.slice(0, 40).map((s, i) => <span key={i} className={`h-full min-w-[6px] flex-1 rounded-[3px] ${SEG[s]}`} />)}
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[13px]">
          <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-go" /><dt className="text-ink-2">Running</dt><dd className="font-semibold tabular-nums text-ink">{counts.running}</dd></div>
          <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-warn" /><dt className="text-ink-2">Need attention</dt><dd className="font-semibold tabular-nums text-ink">{counts.attention}</dd></div>
          <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-ink-3" /><dt className="text-ink-2">Stopped</dt><dd className="font-semibold tabular-nums text-ink">{counts.stopped}</dd></div>
        </dl>
      </div>

      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink">Availability, last 24 hours</h2>
          <span className="text-sm tabular-nums text-ink-2"><span className="text-lg font-semibold text-ink">{formatPercent(avail)}</span></span>
        </div>
        {hasData ? (
          <>
            <Ribbon cells={cells} goodAt={0.9} height={36} className="mt-3" summary={`Fleet online ${formatPercent(avail)} of the last 24 hours`} />
            <div className="mt-1.5 flex justify-between text-[12px] text-ink-3"><span>24 h ago</span><span>Now</span></div>
          </>
        ) : (
          <p className="mt-3 text-[13px] text-ink-3">The timeline appears after your bots have been online for a little while.</p>
        )}
      </div>

      <div className="lg:hidden lg:col-span-2"><SlotMeter /></div>
    </section>
  );
}

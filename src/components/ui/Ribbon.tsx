import React, { useEffect, useState } from 'react';

const SLOT_MS = 30 * 60_000;

/**
 * 24h availability ribbon: 48 slots of 30 minutes, oldest on the left.
 * full = online the whole slot, amber = connection was interrupted in that slot, grey = offline, faint = no data yet.
 * The cells fill in once on load (reduced-motion users get no animation).
 */
export function Ribbon({
  cells,
  height = 20,
  className = '',
  summary,
  goodAt = 0.995,
}: {
  cells: Array<number | null>;
  height?: number;
  className?: string;
  /** Spoken summary, e.g. "Online 99% of the last 24 hours". */
  summary?: string;
  /** Cells at or above this value are drawn as fully healthy. Aggregates use a lower bar than single bots. */
  goodAt?: number;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const start = now - cells.length * SLOT_MS;
  const timeFmt = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div role="img" aria-label={summary || '24 hour availability'} className={`flex items-end gap-[2px] ${className}`} style={{ height }}>
      {cells.map((v, i) => {
        const from = start + i * SLOT_MS;
        const title =
          v === null ? `${timeFmt(from)}: no data` : `${timeFmt(from)}: online ${Math.round(v * 100)}% of this half hour`;
        const tone = v === null ? 'bg-surface-3/40' : v >= goodAt ? 'bg-go' : v > 0 ? 'bg-warn' : 'bg-edge-2';
        return (
          <span
            key={i}
            title={title}
            className={`ribbon-cell block flex-1 rounded-[2px] ${tone}`}
            style={{ height: v === null ? '35%' : '100%', animationDelay: `${i * 9}ms` }}
          />
        );
      })}
    </div>
  );
}

/** Seven daily bars for the drawer. */
export function DailyBars({ values }: { values: Array<number | null> }) {
  const labels = values.map((_, i) => {
    const d = new Date(Date.now() - (values.length - 1 - i) * 86_400_000);
    return d.toLocaleDateString([], { weekday: 'short' });
  });
  return (
    <div className="flex items-end gap-2" role="img" aria-label="Availability for the last 7 days">
      {values.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
          <div className="flex h-14 w-full items-end rounded-[4px] bg-surface-2">
            <div
              className={`w-full rounded-[4px] ${v === null ? '' : v >= 0.98 ? 'bg-go' : v > 0.5 ? 'bg-warn' : 'bg-stop/80'}`}
              style={{ height: v === null ? 0 : `${Math.max(4, Math.round(v * 100))}%` }}
              title={v === null ? `${labels[i]}: no data` : `${labels[i]}: ${Math.round(v * 100)}% online`}
            />
          </div>
          <span className="text-[11px] text-ink-3">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

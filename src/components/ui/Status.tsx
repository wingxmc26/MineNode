import React from 'react';
import type { BotConnectionStatus } from '../../types.js';
import { pingLevel } from '../../lib/format.js';

export type Tone = 'go' | 'warn' | 'stop' | 'idle';

export interface StatusMeta { label: string; tone: Tone; working: boolean; active: boolean }

export function statusMeta(status: BotConnectionStatus | undefined): StatusMeta {
  switch (status) {
    case 'online': return { label: 'Online', tone: 'go', working: false, active: true };
    case 'connecting': return { label: 'Connecting', tone: 'warn', working: true, active: true };
    case 'reconnecting': return { label: 'Reconnecting', tone: 'warn', working: true, active: true };
    case 'kicked': return { label: 'Kicked', tone: 'warn', working: false, active: false };
    case 'error': return { label: 'Connection error', tone: 'stop', working: false, active: false };
    default: return { label: 'Offline', tone: 'idle', working: false, active: false };
  }
}

export const toneText: Record<Tone, string> = { go: 'text-go', warn: 'text-warn', stop: 'text-stop', idle: 'text-ink-3' };
export const toneBg: Record<Tone, string> = { go: 'bg-go', warn: 'bg-warn', stop: 'bg-stop', idle: 'bg-ink-3' };

export function StatusDot({ status, className = '' }: { status: BotConnectionStatus | undefined; className?: string }) {
  const m = statusMeta(status);
  return <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${toneBg[m.tone]} ${m.working ? 'animate-working' : ''} ${className}`} />;
}

/** Dot + label. The label is always present so colour is never the only signal. */
export function StatusPill({ status, label }: { status: BotConnectionStatus | undefined; label?: string }) {
  const m = statusMeta(status);
  return (
    <span className={`inline-flex items-center gap-2 text-[13px] font-semibold ${toneText[m.tone]}`}>
      <StatusDot status={status} />
      {label ?? m.label}
    </span>
  );
}

/** Five rising bars, like the ping indicator in Minecraft's server list. */
export function SignalBars({ ping, online }: { ping?: number | null; online: boolean }) {
  const level = pingLevel(ping, online);
  const tone = level >= 4 ? 'bg-go' : level === 3 ? 'bg-warn' : 'bg-stop';
  return (
    <span
      role="img"
      aria-label={online ? (ping ? `Ping ${ping} milliseconds` : 'Connected') : 'Not connected'}
      className="inline-flex h-4 items-end gap-[2px]"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={`w-[3px] rounded-[1px] ${n <= level ? tone : 'bg-edge-2'}`}
          style={{ height: `${n * 3 + 1}px` }}
        />
      ))}
    </span>
  );
}

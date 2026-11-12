import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleAlert, Info } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { relativeTime } from '../../lib/format.js';
import type { ActivityLog } from '../../types.js';

const LEVEL_ICON = {
  info: <Info className="h-4 w-4 text-ink-3" />,
  success: <CheckCircle2 className="h-4 w-4 text-go" />,
  warning: <AlertTriangle className="h-4 w-4 text-warn" />,
  error: <CircleAlert className="h-4 w-4 text-stop" />,
} as const;

/** Tidy the server's detail line: bots are named, never shown by internal id. */
function tidy(details: string): string {
  return details.replace(/^Profile [A-Za-z0-9_-]{8,}:\s*/, '').replace(/\bprofile (ID )?[A-Za-z0-9_-]{16,}\b/gi, 'the bot');
}

/**
 * Recent things that happened to this account's bots. Refreshes every 30 seconds and shortly after any bot changes state,
 * so a kick or a reconnect shows up without a manual reload.
 */
export function ActivityFeed({ changeKey, onOpenBot }: { changeKey: string; onOpenBot: (id: string) => void }) {
  const { authFetch, currentUser } = useAuth();
  const [items, setItems] = useState<ActivityLog[] | null>(null);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/activity?limit=14');
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as ActivityLog[];
      if (alive.current) { setItems(data); setFailed(false); }
    } catch {
      if (alive.current) setFailed(true);
    }
  }, [authFetch]);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!currentUser) return;
    void load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [currentUser, load]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 1500);
    return () => clearTimeout(t);
  }, [changeKey, load]);

  return (
    <section aria-label="Recent activity" className="panel">
      <div className="border-b border-edge px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Recent activity</h2>
      </div>
      {items === null && !failed && (
        <div className="space-y-3 p-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-surface-2" />)}
        </div>
      )}
      {failed && items === null && (
        <p className="p-4 text-[13px] text-ink-3">Activity could not be loaded. It will try again in a moment.</p>
      )}
      {items && items.length === 0 && (
        <p className="p-4 text-[13px] text-ink-3">Nothing yet. Starts, stops, kicks and reconnects of your bots appear here.</p>
      )}
      {items && items.length > 0 && (
        <ol className="max-h-[420px] divide-y divide-edge overflow-y-auto">
          {items.map((it) => {
            const body = (
              <>
                <span className="mt-0.5 shrink-0">{LEVEL_ICON[it.level ?? 'info']}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-ink">{it.action}</span>
                  <span className="line-clamp-2 break-words text-[13px] text-ink-3">{tidy(it.details)}</span>
                </span>
                <time className="shrink-0 text-[12px] text-ink-3" dateTime={it.timestamp} title={new Date(it.timestamp).toLocaleString()}>{relativeTime(it.timestamp)}</time>
              </>
            );
            return (
              <li key={it.id}>
                {it.profileId ? (
                  <button type="button" onClick={() => onOpenBot(it.profileId!)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2/60">{body}</button>
                ) : (
                  <div className="flex items-start gap-3 px-4 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import type { ActivityLog } from '../../types.js';

const CATEGORIES: Array<{ id: '' | ActivityLog['category']; label: string }> = [
  { id: '', label: 'All' },
  { id: 'bot', label: 'Bots' },
  { id: 'user', label: 'Users' },
  { id: 'admin', label: 'Admin' },
  { id: 'feature', label: 'Features' },
  { id: 'security', label: 'Security' },
];

const CATEGORY_TONE: Record<ActivityLog['category'], string> = {
  bot: 'text-go', user: 'text-info', admin: 'text-warn', feature: 'text-ink-2', security: 'text-stop',
};

/** Platform activity with filters and a CSV export of whatever the filters show. */
export function ActivityLogPanel() {
  const { authFetch } = useAuth();
  const toast = useToast();
  const [category, setCategory] = useState<'' | ActivityLog['category']>('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [logs, setLogs] = useState<ActivityLog[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => { const t = setTimeout(() => setDebounced(query.trim()), 300); return () => clearTimeout(t); }, [query]);

  const qs = useCallback(() => {
    const p = new URLSearchParams();
    if (category) p.set('category', category);
    if (debounced) p.set('q', debounced);
    p.set('limit', '200');
    return p.toString();
  }, [category, debounced]);

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`/api/admin/logs?${qs()}`);
      if (!res.ok) throw new Error(String(res.status));
      setLogs(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch, qs]);

  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await authFetch(`/api/admin/logs.csv?${qs()}`);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'minenode-activity.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error('The export failed', 'Try again in a moment.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <section aria-label="Activity log" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input className="input pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search action, details or email" aria-label="Search the log" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category">
          {CATEGORIES.map((c) => <button key={c.label} type="button" className="chip" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>)}
        </div>
        <button type="button" className="btn btn-secondary btn-sm ml-auto" onClick={exportCsv} disabled={exporting}>
          <Download className="h-4 w-4" /> {exporting ? 'Preparing…' : 'Export CSV'}
        </button>
      </div>

      <div className="panel overflow-hidden">
        {logs === null ? (
          <div className="px-6 py-10 text-center text-sm text-ink-3">
            {failed ? <>The log could not be loaded. <button type="button" className="font-semibold text-info hover:underline" onClick={load}>Try again</button></> : 'Loading…'}
          </div>
        ) : logs.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-ink-3">No entries match these filters.</div>
        ) : (
          <ul className="max-h-[640px] divide-y divide-edge overflow-y-auto">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
                <time className="w-40 shrink-0 text-[13px] tabular-nums text-ink-3" dateTime={l.timestamp}>{new Date(l.timestamp).toLocaleString([], { hourCycle: 'h23', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                <span className={`w-16 shrink-0 text-[13px] font-semibold capitalize ${CATEGORY_TONE[l.category] ?? 'text-ink-2'}`}>{l.category}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-ink"><span className="font-semibold">{l.action}</span> <span className="text-ink-3">{l.userEmail}</span></div>
                  {l.details && <div className="mt-0.5 break-words text-[13px] text-ink-2">{l.details}</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

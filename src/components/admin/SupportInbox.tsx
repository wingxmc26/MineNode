import React, { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { relativeTime } from '../../lib/format.js';
import type { SupportRequest, SupportRequestType } from '../../types.js';

const TYPE_LABEL: Record<SupportRequestType, string> = {
  bot_limit: 'More bot slots',
  feature_limit: 'More feature uploads',
  general: 'General help',
};
const FILTERS: Array<{ id: '' | 'open' | 'approved' | 'rejected'; label: string }> = [
  { id: 'open', label: 'Waiting' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Declined' },
  { id: '', label: 'All' },
];
const STATUS_STYLE: Record<SupportRequest['status'], string> = {
  open: 'text-warn bg-warn/10 border-warn/30',
  approved: 'text-go bg-go/10 border-go/30',
  rejected: 'text-stop bg-stop/10 border-stop/30',
};
const STATUS_LABEL: Record<SupportRequest['status'], string> = { open: 'Waiting', approved: 'Approved', rejected: 'Declined' };

function RequestCard({ r, onResolved }: { r: SupportRequest; onResolved: () => void }) {
  const { authFetch } = useAuth();
  const toast = useToast();
  const isLimit = r.type !== 'general';
  const [value, setValue] = useState(String(r.requestedValue ?? ''));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<null | 'approve' | 'reject'>(null);
  const [error, setError] = useState<string | null>(null);

  const resolve = async (action: 'approve' | 'reject') => {
    setBusy(action);
    setError(null);
    try {
      const res = await authFetch(`/api/admin/support/${r.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ action, note, value: action === 'approve' && isLimit ? Number(value) : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'The request could not be updated.'); return; }
      toast.success(action === 'approve' ? (isLimit ? `Limit set to ${value}` : 'Marked as answered') : 'Request declined', r.userEmail);
      onResolved();
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-ink">{r.displayName || r.userEmail}</span>
            <span className="text-[13px] text-ink-3">{r.userEmail}</span>
          </div>
          <div className="mt-0.5 text-[13px] text-ink-2">
            {TYPE_LABEL[r.type]}
            {isLimit && r.requestedValue ? <> · {r.currentValue ?? '?'} to <span className="font-semibold text-ink">{r.requestedValue}</span></> : null}
            <span className="text-ink-3"> · {relativeTime(r.createdAt)}</span>
          </div>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
      </div>

      <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-ground/60 px-3 py-2.5 text-sm text-ink-2">{r.message}</p>

      {r.status === 'open' ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {isLimit && (
            <label className="field">
              <span className="field-label">Grant limit</span>
              <input className="input w-28 tabular-nums" type="number" min={1} max={999} value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
          )}
          <label className="field min-w-[200px] flex-1">
            <span className="field-label">Note to the user (optional)</span>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={isLimit ? 'Approved for your community servers' : 'Replied by email'} />
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => resolve('approve')}>
              <Check className="h-4 w-4" /> {busy === 'approve' ? 'Saving…' : isLimit ? 'Approve' : 'Mark answered'}
            </button>
            <button type="button" className="btn btn-danger" disabled={!!busy} onClick={() => resolve('reject')}>
              <X className="h-4 w-4" /> {busy === 'reject' ? 'Saving…' : 'Decline'}
            </button>
          </div>
          {error && <p role="alert" className="basis-full text-[13px] text-stop">{error}</p>}
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-ink-3">
          {r.status === 'approved' && r.grantedValue ? `Limit set to ${r.grantedValue}. ` : ''}
          {r.adminNote ? `“${r.adminNote}” ` : ''}
          {r.resolvedBy ? `By ${r.resolvedBy}${r.resolvedAt ? `, ${relativeTime(r.resolvedAt)}` : ''}.` : ''}
        </p>
      )}
    </li>
  );
}

/** Requests from users: more bot slots, more feature uploads, or general help. */
export function SupportInbox({ onChanged }: { onChanged?: () => void }) {
  const { authFetch } = useAuth();
  const [filter, setFilter] = useState<'' | 'open' | 'approved' | 'rejected'>('open');
  const [items, setItems] = useState<SupportRequest[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`/api/admin/support${filter ? `?status=${filter}` : ''}`);
      if (!res.ok) throw new Error(String(res.status));
      setItems(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch, filter]);

  useEffect(() => { setItems(null); void load(); const t = setInterval(load, 20_000); return () => clearInterval(t); }, [load]);

  return (
    <section aria-label="Support requests" className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter requests">
        {FILTERS.map((f) => (
          <button key={f.label} type="button" className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
        ))}
      </div>

      {items === null ? (
        failed ? (
          <div className="panel px-6 py-10 text-center text-sm text-ink-3">
            Requests could not be loaded. <button type="button" className="font-semibold text-info hover:underline" onClick={load}>Try again</button>
          </div>
        ) : (
          <div className="panel h-28 animate-working" aria-busy="true" />
        )
      ) : items.length === 0 ? (
        <div className="panel px-6 py-12 text-center">
          <p className="text-sm font-semibold text-ink">{filter === 'open' ? 'No requests waiting' : 'Nothing here'}</p>
          <p className="mt-1 text-[13px] text-ink-3">{filter === 'open' ? 'When a user asks for more slots or help, it shows up here.' : 'Try another filter.'}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((r) => <RequestCard key={r.id} r={r} onResolved={() => { void load(); onChanged?.(); }} />)}
        </ul>
      )}
    </section>
  );
}

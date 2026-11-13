import React, { useCallback, useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { Modal } from '../ui/Dialog.js';
import { useAuth } from '../../context/AuthContext.js';
import { useUI } from '../../context/UIContext.js';
import { useToast } from '../../context/ToastContext.js';
import { relativeTime } from '../../lib/format.js';
import type { SupportRequest, SupportRequestType } from '../../types.js';

const TYPE_LABEL: Record<SupportRequestType, string> = {
  bot_limit: 'More bot slots',
  feature_limit: 'More feature uploads',
  general: 'Something else',
};

const STATUS_STYLE: Record<SupportRequest['status'], string> = {
  open: 'text-warn bg-warn/10 border-warn/30',
  approved: 'text-go bg-go/10 border-go/30',
  rejected: 'text-stop bg-stop/10 border-stop/30',
};
const STATUS_LABEL: Record<SupportRequest['status'], string> = { open: 'Waiting', approved: 'Approved', rejected: 'Declined' };

/** "Ask the administrators" dialog: limit increases and general help, plus the direct email address. */
export function SupportModal() {
  const { supportOpen, closeSupport, supportPrefill } = useUI();
  const { authFetch, account, publicSettings } = useAuth();
  const toast = useToast();

  const [type, setType] = useState<SupportRequestType>('bot_limit');
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SupportRequest[]>([]);

  const botLimit = account?.botLimit ?? 3;
  const featureLimit = account?.featureLimit ?? 5;
  const current = type === 'bot_limit' ? botLimit : featureLimit;
  const isLimit = type !== 'general';

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/support');
      if (res.ok) setHistory(await res.json());
    } catch { /* the form still works without history */ }
  }, [authFetch]);

  useEffect(() => {
    if (!supportOpen) return;
    setError(null);
    setType(supportPrefill?.type ?? 'bot_limit');
    void load();
  }, [supportOpen, supportPrefill, load]);

  useEffect(() => { setValue(isLimit ? String(current + 1) : ''); }, [type, current, isLimit, supportOpen]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({ type, requestedValue: isLimit ? Number(value) : undefined, message }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'The request could not be sent.'); return; }
      toast.success('Request sent', 'An administrator will review it. You will see the answer here.');
      setMessage('');
      void load();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const mail = `mailto:${publicSettings.supportEmail}?subject=${encodeURIComponent('MineNode support')}&body=${encodeURIComponent(`Account: ${account?.email ?? ''}\n\n`)}`;

  return (
    <Modal
      open={supportOpen}
      onClose={closeSupport}
      title="Ask the administrators"
      subtitle="Need more bots, more feature uploads or help with something? Send a request."
      maxWidth={560}
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="field">
          <span className="field-label">What do you need?</span>
          <select className="select" value={type} onChange={(e) => setType(e.target.value as SupportRequestType)} data-autofocus>
            {(Object.keys(TYPE_LABEL) as SupportRequestType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </label>

        {isLimit && (
          <label className="field">
            <span className="field-label">New limit</span>
            <input className="input w-32 tabular-nums" type="number" min={current + 1} max={100} value={value} onChange={(e) => setValue(e.target.value)} required />
            <span className="field-hint">Your limit is {current} today.</span>
          </label>
        )}

        <label className="field">
          <span className="field-label">{isLimit ? 'What will you use it for?' : 'How can we help?'}</span>
          <textarea className="textarea" rows={4} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={isLimit ? 'For example: I keep three community servers online and want a bot on each.' : 'Describe what you were doing and what you expected.'} required />
        </label>

        {error && <p role="alert" className="rounded-lg border border-stop/30 bg-stop/10 px-3 py-2 text-sm text-stop">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <a href={mail} className="inline-flex items-center gap-2 text-[13px] text-ink-2 hover:text-ink">
            <Mail className="h-4 w-4" /> Prefer email? {publicSettings.supportEmail}
          </a>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
        </div>
      </form>

      <div className="mt-6 border-t border-edge pt-4">
        <h3 className="text-sm font-semibold text-ink">Your requests</h3>
        {history.length === 0 ? (
          <p className="mt-2 text-[13px] text-ink-3">Nothing sent yet. Answers from the administrators show up here.</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {history.slice(0, 6).map((r) => (
              <li key={r.id} className="rounded-xl border border-edge bg-ground/50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-ink">
                    {TYPE_LABEL[r.type]}{r.requestedValue ? ` (${r.currentValue ?? '?'} to ${r.requestedValue})` : ''}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[12px] font-semibold ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] text-ink-3">{r.message}</p>
                {r.status !== 'open' && (
                  <p className="mt-1.5 text-[13px] text-ink-2">
                    {r.status === 'approved' && r.grantedValue ? `Your limit is now ${r.grantedValue}. ` : ''}
                    {r.adminNote}
                  </p>
                )}
                <p className="mt-1 text-[12px] text-ink-3">Sent {relativeTime(r.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

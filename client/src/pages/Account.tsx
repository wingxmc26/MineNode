import { useState } from 'react';
import { sendEmailVerification, sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../firebase';
import { api, ApiError, errMsg } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ago, fmtDate, useAsync } from '../lib/hooks';
import type { Plan } from '../lib/types';
import { Badge, Button, Card, Empty, ErrorState, Field, Icon, Modal, PageHeader, Skeleton, Toggle, cx, useToast } from '../components/ui';

// ---------------- Support ----------------
interface Ticket { id: string; subject: string; priority: string; status: 'open' | 'pending' | 'closed'; messages: { from: 'user' | 'staff'; authorName: string; text: string; at: number }[]; updatedAt: number }
const tone = { open: 'cyan', pending: 'amber', closed: 'default' } as const;

export function Support() {
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(() => api<{ tickets: Ticket[] }>('/support/tickets'), []);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [f, setF] = useState({ subject: '', message: '', priority: 'normal' });
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const ticket = data?.tickets.find((t) => t.id === openId);

  const create = async () => {
    setBusy(true);
    try { await api('/support/tickets', { method: 'POST', body: f }); toast.success('Ticket created'); setCreating(false); setF({ subject: '', message: '', priority: 'normal' }); reload(true); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const send = async () => {
    if (!ticket || !reply.trim()) return;
    setBusy(true);
    try { await api(`/support/tickets/${ticket.id}/reply`, { method: 'POST', body: { message: reply } }); setReply(''); reload(true); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const close = async () => {
    if (!ticket) return;
    try { await api(`/support/tickets/${ticket.id}/close`, { method: 'POST' }); toast.success('Ticket closed'); reload(true); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <>
      <PageHeader title="Support" subtitle="Get help from the MineNode team." actions={<Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" className="h-4 w-4" />New ticket</Button>} />
      {loading ? <Skeleton className="h-40" /> : error ? <ErrorState message={error} onRetry={reload} />
        : !data!.tickets.length ? <Empty icon="life" title="No tickets yet" text="Open a ticket if you need help with a bot, billing or your account." action={<Button variant="primary" onClick={() => setCreating(true)}>New ticket</Button>} />
        : <div className="space-y-2">{data!.tickets.map((t) => (
          <button key={t.id} onClick={() => setOpenId(t.id)} className="glass glass-hover flex w-full items-center justify-between gap-3 p-4 text-left">
            <div className="min-w-0"><div className="truncate font-extrabold">{t.subject}</div><div className="text-xs text-slate-400">{t.messages.length} message(s) · updated {ago(t.updatedAt)}</div></div>
            <Badge tone={tone[t.status]}>{t.status}</Badge>
          </button>
        ))}</div>}

      <Modal open={creating} onClose={() => setCreating(false)} title="New ticket">
        <div className="space-y-3">
          <Field label="Subject"><input className="input" maxLength={120} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label="Priority"><select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></Field>
          <Field label="How can we help?"><textarea className="input min-h-32" maxLength={4000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button onClick={() => setCreating(false)}>Cancel</Button><Button variant="primary" loading={busy} disabled={f.subject.trim().length < 3 || f.message.trim().length < 5} onClick={create}>Submit</Button></div>
        </div>
      </Modal>

      <Modal open={!!ticket} onClose={() => setOpenId(null)} title={ticket?.subject ?? ''} wide>
        {ticket && (
          <div className="space-y-3">
            <div className="max-h-80 space-y-2 overflow-y-auto">{ticket.messages.map((m, i) => (
              <div key={i} className={cx('rounded-2xl border p-3 text-sm', m.from === 'staff' ? 'border-cyan-400/30 bg-cyan-400/10' : 'border-white/10 bg-white/5')}>
                <div className="mb-1 text-xs text-slate-400">{m.from === 'staff' ? `${m.authorName} (support)` : 'You'} · {fmtDate(m.at)}</div>
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
              </div>
            ))}</div>
            {ticket.status !== 'closed' ? (
              <>
                <textarea className="input min-h-20" maxLength={4000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply…" aria-label="Reply" />
                <div className="flex justify-between"><Button variant="danger" onClick={close}>Close ticket</Button><Button variant="primary" loading={busy} disabled={!reply.trim()} onClick={send}>Send reply</Button></div>
              </>
            ) : <p className="text-sm text-slate-400">This ticket is closed.</p>}
          </div>
        )}
      </Modal>
    </>
  );
}

// ---------------- Plans ----------------
export function Plans() {
  const toast = useToast();
  const { profile } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api<{ plans: Plan[] }>('/plans'), []);
  const [busy, setBusy] = useState('');

  const upgrade = async (p: Plan) => {
    setBusy(p.id);
    try {
      const r = await api<{ url?: string }>('/billing/checkout', { method: 'POST', body: { plan: p.id } });
      if (r.url) window.location.assign(r.url);
    } catch (e) {
      // 501 = no payment provider connected. Nothing was charged and the plan did not change.
      if (e instanceof ApiError && e.code === 'PAYMENT_PROVIDER_NOT_CONFIGURED') toast.info('Online payments are not enabled yet. Your plan has not changed — open a support ticket to arrange an upgrade.');
      else toast.error(errMsg(e));
    } finally { setBusy(''); }
  };

  if (loading) return <Skeleton className="h-72" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const rows: [string, keyof Plan['limits']][] = [['Bot profiles', 'maxBots'], ['Running at once', 'maxRunningBots'], ['Installed features', 'maxInstalledFeatures'], ['Custom features', 'maxCustomFeatures']];
  return (
    <>
      <PageHeader title="Plans" subtitle={`You are on the ${profile!.user.planName} plan.`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data!.plans.map((p) => {
          const current = p.id === profile!.user.plan;
          return (
            <Card key={p.id} className={cx('flex flex-col p-5', p.highlighted && '!border-cyan-400/40')}>
              <div className="flex items-center justify-between"><h3 className="text-lg font-extrabold">{p.name}</h3>{current && <Badge tone="green">Current</Badge>}</div>
              <div className="mt-2 text-3xl font-extrabold">{p.priceMonthly === null ? 'Custom' : p.priceMonthly === 0 ? 'Free' : <>${p.priceMonthly}<span className="text-sm font-semibold text-slate-400">/mo</span></>}</div>
              <p className="mt-1 text-sm text-slate-400">{p.description}</p>
              <ul className="my-4 flex-1 space-y-1.5 text-sm">{p.features.map((x) => <li key={x} className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />{x}</li>)}</ul>
              <Button variant={p.highlighted ? 'primary' : 'default'} disabled={current} loading={busy === p.id} onClick={() => upgrade(p)}>{current ? 'Your plan' : p.priceMonthly === null ? 'Contact us' : 'Upgrade'}</Button>
            </Card>
          );
        })}
      </div>
      <Card className="mt-6 overflow-x-auto p-4">
        <h3 className="mb-3 font-extrabold">Compare limits</h3>
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="text-xs uppercase text-slate-400"><tr><th className="py-2">Limit</th>{data!.plans.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
          <tbody>{rows.map(([l, k]) => <tr key={k} className="border-t border-white/5"><td className="py-2 font-bold">{l}</td>{data!.plans.map((p) => <td key={p.id} className="tabular-nums">{p.limits[k]}</td>)}</tr>)}</tbody>
        </table>
        <p className="mt-3 text-xs text-slate-400">Online checkout is not connected yet. No payment is taken and your plan only changes after a verified payment or an administrator action.</p>
      </Card>
    </>
  );
}

// ---------------- Settings ----------------
export function Settings() {
  const toast = useToast();
  const { profile, fbUser, refresh, logout } = useAuth();
  const u = profile!.user;
  const [name, setName] = useState(u.displayName);
  const [busy, setBusy] = useState(false);

  const save = async (body: unknown, msg: string) => {
    setBusy(true);
    try { await api('/me', { method: 'PATCH', body }); await refresh(); toast.success(msg); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const reset = async () => { try { await sendPasswordResetEmail(auth, u.email); toast.success(`Password reset email sent to ${u.email}`); } catch (e) { toast.error(errMsg(e)); } };
  const verify = async () => { try { if (fbUser) await sendEmailVerification(fbUser); toast.success('Verification email sent'); } catch (e) { toast.error(errMsg(e)); } };

  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile and account." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <h3 className="font-extrabold">Profile</h3>
          <Field label="Display name"><input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email"><input className="input" value={u.email} disabled /></Field>
          <div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="cyan">{u.role}</Badge><Badge>{u.planName} plan</Badge><span className="text-slate-400">Member since {fmtDate(u.createdAt)}</span></div>
          <Button variant="primary" loading={busy} disabled={!name.trim() || name.trim() === u.displayName} onClick={() => save({ displayName: name.trim() }, 'Profile updated')}>Save profile</Button>
        </Card>
        <Card className="space-y-4 p-5">
          <h3 className="font-extrabold">Preferences</h3>
          <Toggle label="Email notifications" description="Receive updates about your tickets and announcements." checked={u.settings.emailNotifications} onChange={(v) => save({ settings: { emailNotifications: v } }, 'Preference saved')} />
        </Card>
        <Card className="space-y-3 p-5">
          <h3 className="font-extrabold">Security</h3>
          <div className="flex items-center justify-between gap-3 text-sm"><span>Email {fbUser?.emailVerified ? <Badge tone="green">verified</Badge> : <Badge tone="amber">not verified</Badge>}</span>{!fbUser?.emailVerified && <Button size="sm" onClick={verify}>Send verification</Button>}</div>
          <div className="flex items-center justify-between gap-3 text-sm"><span>Password</span><Button size="sm" onClick={reset}>Send reset email</Button></div>
        </Card>
        <Card className="space-y-3 p-5">
          <h3 className="font-extrabold">Session</h3>
          <p className="text-sm text-slate-400">Your account data is stored securely and loads on any device you sign in from.</p>
          <Button variant="danger" onClick={() => logout()}><Icon name="logout" className="h-4 w-4" />Log out</Button>
        </Card>
      </div>
    </>
  );
}

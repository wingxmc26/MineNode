import { useMemo, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { api, errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ago, fmtDate, fmtDuration, useAsync, useDebounced } from '../../lib/hooks';
import type { Feature, Plan } from '../../lib/types';
import { AppLayout } from '../../components/Layout';
import { BarChart, Badge, Button, Card, Empty, ErrorState, Field, Icon, Modal, PageHeader, Skeleton, Stat, StatusBadge, Tabs, Toggle, useConfirm, useToast } from '../../components/ui';
import { FeatureConfigEditor, defaultConfigFor } from '../Marketplace';

interface AUser { uid: string; email: string; displayName: string; role: string; plan: string; status: string; statusReason: string | null; limits: Record<string, number>; createdAt: number; lastSeenAt: number }

function Gate({ perm, children }: { perm: string; children: React.ReactNode }) {
  const { can } = useAuth();
  if (!can(perm)) return <Empty icon="shield" title="No permission" text="Your role doesn't include access to this section." />;
  return <>{children}</>;
}
const Load = ({ s, children }: { s: { loading: boolean; error: string | null; reload: () => void }; children: React.ReactNode }) =>
  s.loading ? <Skeleton className="h-48" /> : s.error ? <ErrorState message={s.error} onRetry={s.reload} /> : <>{children}</>;

export function AdminLayoutRoutes() {
  const { can } = useAuth();
  return (
    <Routes>
      <Route element={<AppLayout admin />}>
        <Route index element={can('system.view') ? <Gate perm="system.view"><Overview /></Gate> : <Navigate to={can('users.view') ? 'users' : 'tickets'} replace />} />
        <Route path="users" element={<Gate perm="users.view"><Users /></Gate>} />
        <Route path="bots" element={<Gate perm="bots.monitor"><AllBots /></Gate>} />
        <Route path="features" element={<Gate perm="features.manage"><Features /></Gate>} />
        <Route path="plans" element={<Gate perm="plans.manage"><PlansAdmin /></Gate>} />
        <Route path="announcements" element={<Gate perm="announcements.manage"><Announcements /></Gate>} />
        <Route path="tickets" element={<Gate perm="tickets.manage"><Tickets /></Gate>} />
        <Route path="audit" element={<Gate perm="audit.view"><Audit /></Gate>} />
        <Route path="system" element={<Gate perm="system.view"><System /></Gate>} />
        <Route path="config" element={<Gate perm="config.manage"><Config /></Gate>} />
        <Route path="*" element={<Empty icon="search" title="Page not found" />} />
      </Route>
    </Routes>
  );
}

// ---------- Overview ----------
function Overview() {
  const s = useAsync(() => api<{ totals: Record<string, number>; signups: { day: string; signups: number }[]; planCounts: { plan: string; users: number }[] }>('/admin/overview'), []);
  return (
    <>
      <PageHeader title="Overview" subtitle="Platform analytics" />
      <Load s={s}>
        {s.data && <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Users" value={s.data.totals.users} icon="users" /><Stat label="Bot profiles" value={s.data.totals.bots} icon="bot" />
            <Stat label="Running now" value={s.data.totals.runningBots} icon="bolt" tone="green" /><Stat label="Open tickets" value={s.data.totals.openTickets} icon="life" tone="amber" />
            <Stat label="Pending features" value={s.data.totals.pendingFeatures} icon="store" tone="amber" /><Stat label="Suspended" value={s.data.totals.suspended} icon="alert" tone="amber" /><Stat label="Banned" value={s.data.totals.banned} icon="alert" tone="red" />
          </div>
          <Card className="p-4"><h3 className="mb-3 font-extrabold">Signups, last 14 days</h3><BarChart data={s.data.signups.map((d) => ({ label: d.day.slice(5), a: d.signups }))} /></Card>
          <Card className="p-4"><h3 className="mb-2 font-extrabold">Users by plan</h3><div className="flex flex-wrap gap-2">{s.data.planCounts.map((p) => <Badge key={p.plan} tone="cyan">{p.plan}: {p.users}</Badge>)}</div></Card>
        </div>}
      </Load>
    </>
  );
}

// ---------- Users ----------
function Users() {
  const { can, profile } = useAuth();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [role, setRole] = useState('');
  const dq = useDebounced(q);
  const s = useAsync(() => api<{ users: AUser[]; note: string | null }>(`/admin/users?q=${encodeURIComponent(dq)}&status=${status}&role=${role}`), [dq, status, role]);
  const plans = useAsync(() => api<{ plans: Plan[] }>('/plans'), []);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Users" subtitle="Search, moderate and manage accounts" />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <input className="input flex-1" placeholder="Search email, name or UID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <select className="input sm:w-40" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="banned">Banned</option></select>
        <select className="input sm:w-40" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role"><option value="">Any role</option>{['user', 'support', 'admin', 'superadmin'].map((r) => <option key={r}>{r}</option>)}</select>
      </div>
      <Load s={s}>
        {s.data && (!s.data.users.length ? <Empty icon="users" title="No users match" /> : (
          <Card className="overflow-x-auto p-2">
            {s.data.note && <p className="px-3 py-2 text-xs text-amber-300">{s.data.note}</p>}
            <table className="w-full min-w-[40rem] text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="p-3">User</th><th>Role</th><th>Plan</th><th>Status</th><th>Last seen</th></tr></thead>
              <tbody>{s.data.users.map((u) => (
                <tr key={u.uid} className="cursor-pointer border-t border-white/5 hover:bg-white/5" onClick={() => setSel(u.uid)}>
                  <td className="p-3"><div className="font-bold">{u.displayName}</div><div className="text-xs text-slate-400">{u.email}</div></td>
                  <td><Badge tone={u.role === 'user' ? 'default' : 'cyan'}>{u.role}</Badge></td><td>{u.plan}</td>
                  <td><Badge tone={u.status === 'active' ? 'green' : u.status === 'banned' ? 'red' : 'amber'}>{u.status}</Badge></td><td className="text-slate-400">{ago(u.lastSeenAt)}</td>
                </tr>))}</tbody></table>
          </Card>
        ))}
      </Load>
      <Modal open={!!sel} onClose={() => setSel(null)} title="User" wide>
        {sel && <UserDetail uid={sel} self={profile!.user.uid} canModerate={can('users.moderate')} canRole={can('roles.assign')} canPlan={can('users.plan')} plans={plans.data?.plans ?? []} onChanged={() => s.reload(true)} />}
      </Modal>
    </>
  );
}

function UserDetail({ uid, self, canModerate, canRole, canPlan, plans, onChanged }: { uid: string; self: string; canModerate: boolean; canRole: boolean; canPlan: boolean; plans: Plan[]; onChanged: () => void }) {
  const toast = useToast(); const confirm = useConfirm();
  const s = useAsync(() => api<{ user: AUser; bots: { id: string; name: string; host: string; status: any }[]; tickets: { id: string; subject: string; status: string }[] }>(`/admin/users/${uid}`), [uid]);
  const [reason, setReason] = useState('');
  const [lim, setLim] = useState<Record<string, string>>({});
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast.success(msg); await s.reload(true); onChanged(); } catch (e) { toast.error(errMsg(e)); } };
  const setStatus = async (status: 'active' | 'suspended' | 'banned') => {
    if (status !== 'active' && !(await confirm({ title: `${status === 'banned' ? 'Ban' : 'Suspend'} user?`, message: 'All their bots are stopped and they are signed out immediately.', confirmLabel: status === 'banned' ? 'Ban' : 'Suspend', danger: true }))) return;
    await run(() => api(`/admin/users/${uid}/status`, { method: 'PATCH', body: { status, reason: reason || undefined } }), `User ${status}`);
  };
  if (s.loading) return <Skeleton className="h-48" />;
  if (s.error || !s.data) return <ErrorState message={s.error ?? 'Not found'} onRetry={s.reload} />;
  const u = s.data.user; const isSelf = u.uid === self;
  return (
    <div className="space-y-4 text-sm">
      <div><div className="text-lg font-extrabold">{u.displayName}</div><div className="text-slate-400">{u.email} · {u.uid}</div><div className="mt-1 text-xs text-slate-400">Joined {fmtDate(u.createdAt)} · last seen {ago(u.lastSeenAt)}</div></div>
      <div className="flex flex-wrap gap-2"><Badge tone="cyan">{u.role}</Badge><Badge>{u.plan}</Badge><Badge tone={u.status === 'active' ? 'green' : 'red'}>{u.status}</Badge>{u.statusReason && <span className="text-xs text-slate-400">Reason: {u.statusReason}</span>}</div>
      {isSelf && <p className="text-xs text-slate-400">You cannot moderate your own account.</p>}
      {canModerate && !isSelf && (
        <Card className="space-y-2 p-3"><h4 className="font-extrabold">Moderation</h4>
          <input className="input" placeholder="Reason (optional)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
          <div className="flex flex-wrap gap-2">{u.status !== 'active' && <Button variant="primary" onClick={() => setStatus('active')}>{u.status === 'banned' ? 'Unban' : 'Reactivate'}</Button>}{u.status === 'active' && <Button onClick={() => setStatus('suspended')}>Suspend</Button>}{u.status !== 'banned' && <Button variant="danger" onClick={() => setStatus('banned')}>Ban</Button>}</div></Card>
      )}
      {canRole && !isSelf && (
        <Card className="p-3"><h4 className="mb-2 font-extrabold">Role</h4>
          <select className="input" value={u.role} aria-label="Role" onChange={(e) => run(() => api(`/admin/users/${uid}/role`, { method: 'PATCH', body: { role: e.target.value } }), 'Role updated — user must sign in again')}>{['user', 'support', 'admin', 'superadmin'].map((r) => <option key={r}>{r}</option>)}</select></Card>
      )}
      {canPlan && (
        <Card className="space-y-2 p-3"><h4 className="font-extrabold">Plan & limits</h4>
          <select className="input" value={u.plan} aria-label="Plan" onChange={(e) => run(() => api(`/admin/users/${uid}/plan`, { method: 'PATCH', body: { plan: e.target.value } }), 'Plan updated')}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <p className="text-xs text-slate-400">Per-user overrides (blank = use plan). Current: {Object.keys(u.limits).length ? JSON.stringify(u.limits) : 'none'}</p>
          <div className="grid grid-cols-2 gap-2">{(['maxBots', 'maxRunningBots', 'maxInstalledFeatures', 'maxCustomFeatures'] as const).map((k) => <input key={k} className="input" type="number" min={0} placeholder={k} aria-label={k} value={lim[k] ?? ''} onChange={(e) => setLim({ ...lim, [k]: e.target.value })} />)}</div>
          <div className="flex gap-2"><Button onClick={() => run(() => api(`/admin/users/${uid}/plan`, { method: 'PATCH', body: { limits: Object.fromEntries(Object.entries(lim).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])) } }), 'Limits saved')}>Save overrides</Button><Button onClick={() => run(() => api(`/admin/users/${uid}/plan`, { method: 'PATCH', body: { limits: {} } }), 'Overrides cleared')}>Clear</Button></div></Card>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-3"><h4 className="mb-1 font-extrabold">Bots ({s.data.bots.length})</h4>{s.data.bots.map((b) => <div key={b.id} className="flex items-center justify-between py-1"><span>{b.name} <span className="text-xs text-slate-400">{b.host}</span></span><StatusBadge status={b.status} /></div>)}{!s.data.bots.length && <p className="text-slate-400">None</p>}</Card>
        <Card className="p-3"><h4 className="mb-1 font-extrabold">Tickets ({s.data.tickets.length})</h4>{s.data.tickets.map((t) => <div key={t.id} className="flex justify-between py-1"><span className="truncate">{t.subject}</span><Badge>{t.status}</Badge></div>)}{!s.data.tickets.length && <p className="text-slate-400">None</p>}</Card>
      </div>
    </div>
  );
}

// ---------- All bots ----------
function AllBots() {
  const toast = useToast(); const confirm = useConfirm(); const { can } = useAuth();
  const s = useAsync(() => api<{ bots: { id: string; name: string; host: string; port: number; ownerEmail: string | null; status: any; uptimeSec: number; kicks: number; attempts: number }[]; activeSessions: number }>('/admin/bots'), []);
  const [q, setQ] = useState('');
  const list = useMemo(() => (s.data?.bots ?? []).filter((b) => `${b.name} ${b.host} ${b.ownerEmail}`.toLowerCase().includes(q.toLowerCase())), [s.data, q]);
  const stop = async (id: string, name: string) => {
    if (!(await confirm({ title: 'Stop bot session?', message: `Stop "${name}" and prevent it from auto-restarting.`, confirmLabel: 'Stop bot', danger: true }))) return;
    try { await api(`/admin/bots/${id}/stop`, { method: 'POST', body: { reason: 'Admin action' } }); toast.success('Bot stopped'); s.reload(true); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <>
      <PageHeader title="All bots" subtitle={`${s.data?.activeSessions ?? 0} active sessions`} actions={<Button onClick={() => s.reload(true)}><Icon name="refresh" className="h-4 w-4" />Refresh</Button>} />
      <input className="input mb-4" placeholder="Search bot, host or owner" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bots" />
      <Load s={s}>{!list.length ? <Empty icon="bot" title="No bots" /> : (
        <Card className="overflow-x-auto p-2"><table className="w-full min-w-[44rem] text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="p-3">Bot</th><th>Owner</th><th>Status</th><th>Uptime</th><th>Kicks</th><th /></tr></thead>
          <tbody>{list.map((b) => <tr key={b.id} className="border-t border-white/5"><td className="p-3"><div className="font-bold">{b.name}</div><div className="text-xs text-slate-400">{b.host}:{b.port}</div></td><td className="text-slate-300">{b.ownerEmail ?? '—'}</td><td><StatusBadge status={b.status} /></td><td>{fmtDuration(b.uptimeSec)}</td><td>{b.kicks}</td>
            <td className="pr-3 text-right">{can('bots.stop') && b.status !== 'offline' && <Button size="sm" variant="danger" onClick={() => stop(b.id, b.name)}>Stop</Button>}</td></tr>)}</tbody></table></Card>
      )}</Load>
    </>
  );
}

// ---------- Marketplace admin ----------
function Features() {
  const toast = useToast(); const confirm = useConfirm();
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | ''>('pending');
  const s = useAsync(() => api<{ features: Feature[] }>(`/admin/features${status ? `?status=${status}` : ''}`), [status]);
  const cats = useAsync(() => api<{ categories: { slug: string; name: string; order: number }[] }>('/admin/categories'), []);
  const meta = useAsync(() => api<{ kinds: { kind: string; label: string }[] }>('/features/meta'), []);
  const [publish, setPublish] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [edit, setEdit] = useState<Feature | null>(null);
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast.success(msg); s.reload(true); } catch (e) { toast.error(errMsg(e)); } };
  const review = async (f: Feature, decision: 'approve' | 'reject') => {
    const note = decision === 'reject' ? window.prompt('Reason for rejection (shown to the author):') ?? '' : '';
    if (decision === 'reject' && !note.trim()) return;
    await run(() => api(`/admin/features/${f.id}/review`, { method: 'POST', body: { decision, note: note || undefined } }), decision === 'approve' ? 'Approved' : 'Rejected');
  };
  const del = async (f: Feature) => { if (await confirm({ title: 'Remove feature?', message: `"${f.name}" will be deleted and uninstalled from every bot.`, confirmLabel: 'Remove', danger: true })) await run(() => api(`/admin/features/${f.id}`, { method: 'DELETE' }), 'Removed'); };
  return (
    <>
      <PageHeader title="Marketplace" subtitle="Review submissions and manage listings" actions={<div className="flex gap-2"><Button onClick={() => setCatOpen(true)}>Categories</Button><Button variant="primary" onClick={() => setPublish(true)}><Icon name="plus" className="h-4 w-4" />Publish</Button></div>} />
      <Tabs value={status} onChange={setStatus} tabs={[{ id: 'pending', label: 'Pending' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Rejected' }, { id: '', label: 'All' }]} />
      <Load s={s}>{!s.data?.features.length ? <Empty icon="store" title="Nothing here" /> : (
        <div className="grid gap-3 md:grid-cols-2">{s.data.features.map((f) => (
          <Card key={f.id} className="p-4">
            <div className="flex items-start justify-between gap-2"><div><div className="font-extrabold">{f.name} <span className="text-xs text-slate-400">v{f.version}</span></div><div className="text-xs text-slate-400">{f.kind} · {f.category} · by {f.authorName} · {f.installCount} installs</div></div><Badge tone={f.status === 'approved' ? 'green' : f.status === 'pending' ? 'amber' : 'red'}>{f.status}</Badge></div>
            <p className="mt-2 text-sm text-slate-300">{f.description}</p>
            <pre className="mt-2 max-h-28 overflow-auto rounded-xl bg-black/30 p-2 text-xs">{JSON.stringify(f.defaultConfig, null, 2)}</pre>
            <div className="mt-3 flex flex-wrap gap-2">
              {f.status !== 'approved' && <Button size="sm" variant="primary" onClick={() => review(f, 'approve')}>Approve</Button>}
              {f.status !== 'rejected' && <Button size="sm" onClick={() => review(f, 'reject')}>Reject</Button>}
              <Button size="sm" onClick={() => setEdit(f)}>Edit</Button>
              <Button size="sm" onClick={() => run(() => api(`/admin/features/${f.id}`, { method: 'PATCH', body: { featured: !f.featured } }), f.featured ? 'Unfeatured' : 'Featured')}>{f.featured ? 'Unfeature' : 'Feature'}</Button>
              <Button size="sm" onClick={() => run(() => api(`/admin/features/${f.id}`, { method: 'PATCH', body: { visibility: f.visibility === 'public' ? 'hidden' : 'public' } }), 'Visibility updated')}>{f.visibility === 'public' ? 'Hide' : 'Show'}</Button>
              <Button size="sm" variant="danger" onClick={() => del(f)}>Remove</Button>
            </div>
          </Card>))}</div>
      )}</Load>

      <Modal open={publish} onClose={() => setPublish(false)} title="Publish feature" wide>
        {publish && <PublishForm cats={cats.data?.categories ?? []} kinds={meta.data?.kinds ?? []} onDone={() => { setPublish(false); s.reload(true); toast.success('Published'); }} onClose={() => setPublish(false)} />}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Edit ${edit?.name ?? ''}`} wide>
        {edit && <EditFeature f={edit} cats={cats.data?.categories ?? []} onDone={() => { setEdit(null); s.reload(true); toast.success('Saved'); }} onClose={() => setEdit(null)} />}
      </Modal>
      <Modal open={catOpen} onClose={() => setCatOpen(false)} title="Categories"><Categories s={cats} /></Modal>
    </>
  );
}

function PublishForm({ cats, kinds, onDone, onClose }: { cats: { slug: string; name: string }[]; kinds: { kind: string; label: string }[]; onDone: () => void; onClose: () => void }) {
  const [f, setF] = useState({ name: '', description: '', category: '', kind: 'chat-responder', version: '1.0.0', featured: false });
  const [cfg, setCfg] = useState(false); const [err, setErr] = useState('');
  if (cfg) return <FeatureConfigEditor kind={f.kind} value={defaultConfigFor(f.kind)} submitLabel="Publish" onCancel={() => setCfg(false)} onSubmit={async (defaultConfig) => { await api('/admin/features', { method: 'POST', body: { ...f, defaultConfig, compatibility: { mcVersions: 'all' }, visibility: 'public' } }); onDone(); }} />;
  return (
    <div className="space-y-3">
      {err && <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{err}</div>}
      <Field label="Name"><input className="input" maxLength={48} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Description"><textarea className="input min-h-20" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Category"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Select…</option>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></Field>
        <Field label="Type"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></Field>
        <Field label="Version"><input className="input" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></Field>
      </div>
      <Toggle label="Featured" checked={f.featured} onChange={(v) => setF({ ...f, featured: v })} />
      <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => (f.name.trim().length < 2 || f.description.trim().length < 10 || !f.category ? setErr('Name, description (10+ chars) and category are required.') : setCfg(true))}>Next: default config</Button></div>
    </div>
  );
}

function EditFeature({ f, cats, onDone, onClose }: { f: Feature; cats: { slug: string; name: string }[]; onDone: () => void; onClose: () => void }) {
  const [v, setV] = useState({ name: f.name, description: f.description, category: f.category, version: f.version });
  const [cfg, setCfg] = useState(false);
  const save = async (extra: object = {}) => { await api(`/admin/features/${f.id}`, { method: 'PATCH', body: { ...v, ...extra } }); onDone(); };
  if (cfg) return <FeatureConfigEditor kind={f.kind} value={f.defaultConfig} submitLabel="Save" onCancel={() => setCfg(false)} onSubmit={(defaultConfig) => save({ defaultConfig })} />;
  return (
    <div className="space-y-3">
      <Field label="Name"><input className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="Description"><textarea className="input min-h-20" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Category"><select className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></Field><Field label="Version"><input className="input" value={v.version} onChange={(e) => setV({ ...v, version: e.target.value })} /></Field></div>
      <div className="flex justify-between"><Button onClick={() => setCfg(true)}>Edit default config</Button><div className="flex gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => save().catch(() => undefined)}>Save</Button></div></div>
    </div>
  );
}

function Categories({ s }: { s: ReturnType<typeof useAsync<{ categories: { slug: string; name: string; order: number }[] }>> }) {
  const toast = useToast(); const [slug, setSlug] = useState(''); const [name, setName] = useState('');
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); s.reload(true); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className="space-y-3">
      <div className="space-y-1">{s.data?.categories.map((c) => <div key={c.slug} className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-sm"><span>{c.name} <span className="text-xs text-slate-400">({c.slug})</span></span><Button size="sm" variant="danger" onClick={() => run(() => api(`/admin/categories/${c.slug}`, { method: 'DELETE' }))}>Delete</Button></div>)}</div>
      <div className="flex gap-2"><input className="input" placeholder="slug" value={slug} onChange={(e) => setSlug(e.target.value)} aria-label="Slug" /><input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" /><Button variant="primary" onClick={() => run(async () => { await api('/admin/categories', { method: 'POST', body: { slug, name } }); setSlug(''); setName(''); })}>Add</Button></div>
    </div>
  );
}

// ---------- Plans ----------
function PlansAdmin() {
  const toast = useToast();
  const s = useAsync(() => api<{ plans: Plan[] }>('/plans'), []);
  const [edit, setEdit] = useState<Plan | null>(null);
  const save = async () => {
    if (!edit) return;
    try { const { id, ...body } = edit as any; delete body.order; await api(`/admin/plans/${id}`, { method: 'PUT', body }); toast.success('Plan saved'); setEdit(null); s.reload(true); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <>
      <PageHeader title="Plans" subtitle="Pricing, limits and feature lists" />
      <Load s={s}><div className="grid gap-3 md:grid-cols-2">{s.data?.plans.map((p) => (
        <Card key={p.id} className="p-4"><div className="flex items-center justify-between"><div className="font-extrabold">{p.name}</div><Button size="sm" onClick={() => setEdit(JSON.parse(JSON.stringify(p)))}>Edit</Button></div>
          <div className="text-sm text-slate-400">{p.priceMonthly === null ? 'Custom pricing' : `$${p.priceMonthly}/mo`} · {p.limits.maxBots} bots · {p.limits.maxRunningBots} running</div></Card>))}</div></Load>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Edit ${edit?.name ?? ''}`} wide>
        {edit && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Monthly price (USD)" hint="Blank = custom"><input className="input" type="number" min={0} value={edit.priceMonthly ?? ''} onChange={(e) => setEdit({ ...edit, priceMonthly: e.target.value === '' ? null : Number(e.target.value) })} /></Field></div>
            <Field label="Description"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">{(['maxBots', 'maxRunningBots', 'maxInstalledFeatures', 'maxCustomFeatures'] as const).map((k) => <Field key={k} label={k}><input className="input" type="number" min={0} value={edit.limits[k]} onChange={(e) => setEdit({ ...edit, limits: { ...edit.limits, [k]: Number(e.target.value) } })} /></Field>)}</div>
            <Field label="Feature bullets (one per line)"><textarea className="input min-h-24" value={edit.features.join('\n')} onChange={(e) => setEdit({ ...edit, features: e.target.value.split('\n').filter((x) => x.trim()) })} /></Field>
            <Toggle label="Highlighted" checked={edit.highlighted} onChange={(v) => setEdit({ ...edit, highlighted: v })} /><Toggle label="Visible to users" checked={edit.visible} onChange={(v) => setEdit({ ...edit, visible: v })} />
            <div className="flex justify-end gap-2"><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save plan</Button></div>
          </div>
        )}
      </Modal>
    </>
  );
}

// ---------- Announcements ----------
interface Ann { id: string; title: string; body: string; level: 'info' | 'warning' | 'critical'; active: boolean; createdAt: number }
function Announcements() {
  const toast = useToast(); const confirm = useConfirm();
  const s = useAsync(() => api<{ announcements: Ann[] }>('/admin/announcements'), []);
  const [f, setF] = useState({ title: '', body: '', level: 'info' });
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast.success(msg); s.reload(true); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <>
      <PageHeader title="Announcements" subtitle="Shown in every user's notification center" />
      <Card className="mb-4 space-y-3 p-4">
        <Field label="Title"><input className="input" maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Message"><textarea className="input min-h-20" maxLength={1000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <div className="flex items-center gap-3"><select className="input w-40" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} aria-label="Level"><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></select><Button variant="primary" disabled={f.title.trim().length < 2 || f.body.trim().length < 2} onClick={() => run(async () => { await api('/admin/announcements', { method: 'POST', body: f }); setF({ title: '', body: '', level: 'info' }); }, 'Published')}>Publish</Button></div>
      </Card>
      <Load s={s}>{!s.data?.announcements.length ? <Empty icon="mega" title="No announcements" /> : <div className="space-y-2">{s.data.announcements.map((a) => (
        <Card key={a.id} className="flex items-start justify-between gap-3 p-4"><div><div className="font-extrabold">{a.title} <Badge tone={a.level === 'critical' ? 'red' : a.level === 'warning' ? 'amber' : 'cyan'}>{a.level}</Badge></div><p className="text-sm text-slate-300">{a.body}</p><div className="text-xs text-slate-500">{fmtDate(a.createdAt)}</div></div>
          <div className="flex shrink-0 flex-col gap-2"><Toggle checked={a.active} onChange={(v) => run(() => api(`/admin/announcements/${a.id}`, { method: 'PATCH', body: { active: v } }), 'Updated')} /><Button size="sm" variant="danger" onClick={async () => { if (await confirm({ title: 'Delete announcement?', message: a.title, confirmLabel: 'Delete', danger: true })) run(() => api(`/admin/announcements/${a.id}`, { method: 'DELETE' }), 'Deleted'); }}>Delete</Button></div></Card>))}</div>}</Load>
    </>
  );
}

// ---------- Tickets ----------
interface ATicket { id: string; subject: string; ownerEmail: string; ownerName: string; priority: string; status: 'open' | 'pending' | 'closed'; messages: { from: string; authorName: string; text: string; at: number }[]; updatedAt: number }
function Tickets() {
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const s = useAsync(() => api<{ tickets: ATicket[] }>(`/admin/tickets${status ? `?status=${status}` : ''}`), [status]);
  const [openId, setOpenId] = useState<string | null>(null); const [reply, setReply] = useState('');
  const t = s.data?.tickets.find((x) => x.id === openId);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); setReply(''); s.reload(true); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <>
      <PageHeader title="Support tickets" />
      <Tabs value={status} onChange={setStatus} tabs={[{ id: 'open', label: 'Open' }, { id: 'pending', label: 'Awaiting user' }, { id: 'closed', label: 'Closed' }, { id: '', label: 'All' }]} />
      <Load s={s}>{!s.data?.tickets.length ? <Empty icon="life" title="No tickets" /> : <div className="space-y-2">{s.data.tickets.map((x) => (
        <button key={x.id} onClick={() => setOpenId(x.id)} className="glass glass-hover flex w-full items-center justify-between gap-3 p-4 text-left"><div className="min-w-0"><div className="truncate font-extrabold">{x.subject}</div><div className="text-xs text-slate-400">{x.ownerEmail} · {x.priority} · {ago(x.updatedAt)}</div></div><Badge tone={x.status === 'open' ? 'cyan' : x.status === 'pending' ? 'amber' : 'default'}>{x.status}</Badge></button>))}</div>}</Load>
      <Modal open={!!t} onClose={() => setOpenId(null)} title={t?.subject ?? ''} wide>
        {t && <div className="space-y-3">
          <div className="max-h-72 space-y-2 overflow-y-auto">{t.messages.map((m, i) => <div key={i} className={`rounded-2xl border p-3 text-sm ${m.from === 'staff' ? 'border-cyan-400/30 bg-cyan-400/10' : 'border-white/10 bg-white/5'}`}><div className="mb-1 text-xs text-slate-400">{m.authorName} · {fmtDate(m.at)}</div><p className="whitespace-pre-wrap break-words">{m.text}</p></div>)}</div>
          <textarea className="input min-h-20" maxLength={4000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to user…" aria-label="Reply" />
          <div className="flex flex-wrap justify-between gap-2"><div className="flex gap-2">{t.status !== 'closed' ? <Button onClick={() => run(() => api(`/admin/tickets/${t.id}`, { method: 'PATCH', body: { status: 'closed' } }))}>Close</Button> : <Button onClick={() => run(() => api(`/admin/tickets/${t.id}`, { method: 'PATCH', body: { status: 'open' } }))}>Reopen</Button>}</div><Button variant="primary" disabled={!reply.trim()} onClick={() => run(() => api(`/admin/tickets/${t.id}/reply`, { method: 'POST', body: { message: reply } }))}>Send reply</Button></div>
        </div>}
      </Modal>
    </>
  );
}

// ---------- Audit / System / Config ----------
function Audit() {
  const s = useAsync(() => api<{ logs: any[] }>('/admin/audit?limit=200'), []);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every administrative action" actions={<Button onClick={() => s.reload(true)}><Icon name="refresh" className="h-4 w-4" />Refresh</Button>} />
      <Load s={s}>{!s.data?.logs.length ? <Empty icon="list" title="No entries yet" /> : (
        <Card className="overflow-x-auto p-2"><table className="w-full min-w-[40rem] text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="p-3">When</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
          <tbody>{s.data.logs.map((l) => <tr key={l.id} className="border-t border-white/5"><td className="p-3 text-slate-400">{fmtDate(l.at)}</td><td>{l.actorEmail ?? l.actorId}</td><td className="font-bold">{l.action}</td><td className="text-slate-400">{l.target?.type}:{l.target?.id}</td></tr>)}</tbody></table></Card>
      )}</Load>
    </>
  );
}

function System() {
  const s = useAsync(() => api<any>('/admin/system'), []);
  const d = s.data;
  return (
    <>
      <PageHeader title="System health" actions={<Button onClick={() => s.reload(true)}><Icon name="refresh" className="h-4 w-4" />Refresh</Button>} />
      <Load s={s}>{d && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Server uptime" value={fmtDuration(d.uptimeSec)} icon="server" /><Stat label="Memory (RSS)" value={`${d.memory.rssMb} MB`} sub={`heap ${d.memory.heapUsedMb} MB`} icon="chart" />
        <Stat label="Bot sessions" value={d.sessions.active} sub={`${d.sessions.online} online / ${d.sessions.total} tracked`} icon="bot" tone="green" /><Stat label="Socket clients" value={d.socketClients} icon="bolt" />
        <Stat label="Firestore" value={d.firestore.ok ? 'OK' : 'Error'} sub={d.firestore.ok ? `${d.firestore.latencyMs} ms` : d.firestore.error} icon="server" tone={d.firestore.ok ? 'green' : 'red'} />
        <Stat label="Node" value={d.node} sub={d.env} icon="box" />
      </div>}</Load>
    </>
  );
}

function Config() {
  const toast = useToast();
  const s = useAsync(() => api<{ config: { maintenanceMode: boolean; maintenanceMessage: string; registrationOpen: boolean; globalMaxRunningBots: number; defaultPlan: string } }>('/admin/config'), []);
  const plans = useAsync(() => api<{ plans: Plan[] }>('/plans'), []);
  const [c, setC] = useState<any>(null);
  const cur = c ?? s.data?.config;
  const save = async () => {
    try { await api('/admin/config', { method: 'PUT', body: cur }); toast.success('Configuration saved'); setC(null); s.reload(true); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <>
      <PageHeader title="Configuration" subtitle="Maintenance mode and global limits" />
      <Load s={s}>{cur && <Card className="max-w-2xl space-y-4 p-5">
        <Toggle label="Maintenance mode" description="Blocks everyone except staff from using the app." checked={cur.maintenanceMode} onChange={(v) => setC({ ...cur, maintenanceMode: v })} />
        <Field label="Maintenance message"><input className="input" maxLength={300} value={cur.maintenanceMessage} onChange={(e) => setC({ ...cur, maintenanceMessage: e.target.value })} /></Field>
        <Toggle label="Registration open" checked={cur.registrationOpen} onChange={(v) => setC({ ...cur, registrationOpen: v })} />
        <Field label="Global running-bot cap" hint="Maximum concurrently running bots across the platform."><input className="input" type="number" min={0} value={cur.globalMaxRunningBots} onChange={(e) => setC({ ...cur, globalMaxRunningBots: Number(e.target.value) })} /></Field>
        <Field label="Default plan for new users"><select className="input" value={cur.defaultPlan} onChange={(e) => setC({ ...cur, defaultPlan: e.target.value })}>{plans.data?.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Button variant="primary" disabled={!c} onClick={save}>Save configuration</Button>
      </Card>}</Load>
    </>
  );
}

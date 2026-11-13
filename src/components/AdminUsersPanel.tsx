import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search, UserPlus, Download, RotateCw, ShieldCheck, ShieldOff, Ban, CheckCircle2, KeyRound, LogOut,
  MailCheck, Trash2, Pencil, X, Bot, Package, Activity, Crown, Square, Copy,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import type { ManagedUser, ManagedUserDetail } from '../types.js';

type Notice = { type: 'success' | 'error'; text: string } | null;

const inputCls = 'w-full px-3 py-2 bg-neutral-900 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-emerald-500';
const btnCls = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
const ghost = `${btnCls} bg-neutral-900 border-neutral-800 text-neutral-300 hover:text-white`;

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70" onClick={onClose} role="dialog" aria-modal="true">
      <div className="w-full max-w-md bg-[#121417] border border-neutral-800 rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <button onClick={onClose} className="text-neutral-500 hover:text-white cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—');

export function AdminUsersPanel() {
  const { authFetch, currentUser, account } = useAuth();
  const actorIsPrimary = !!account && account.role === 'admin' && users_isPrimary(account.email);

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<
    | { kind: 'create' }
    | { kind: 'edit'; user: ManagedUser }
    | { kind: 'suspend'; user: ManagedUser }
    | { kind: 'delete'; user: ManagedUser }
    | { kind: 'link'; user: ManagedUser; link: string }
    | { kind: 'bulk-limits' }
    | null
  >(null);
  const [detail, setDetail] = useState<ManagedUserDetail | null>(null);
  const [busy, setBusy] = useState(false);

  const api = useCallback(async (url: string, method = 'GET', body?: unknown) => {
    const res = await authFetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }, [authFetch]);

  const load = useCallback(async () => {
    try {
      setUsers(await api('/api/admin/users'));
    } catch (e: any) {
      setNotice({ type: 'error', text: e.message });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    try {
      await fn();
      setNotice({ type: 'success', text: okText });
      await load();
      return true;
    } catch (e: any) {
      setNotice({ type: 'error', text: e.message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) =>
      (!q || u.email.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q)) &&
      (roleFilter === 'all' || u.role === roleFilter) &&
      (statusFilter === 'all' || (statusFilter === 'suspended') === u.isSuspended)
    );
  }, [users, search, roleFilter, statusFilter]);

  /** Mirrors the server rules so the UI only offers actions that will be accepted. */
  const canManage = (u: ManagedUser) => !u.isPrimaryAdmin && u.uid !== currentUser?.uid && (u.role !== 'admin' || actorIsPrimary);

  const toggleSelect = (uid: string) => setSelected((s) => { const n = new Set(s); n.has(uid) ? n.delete(uid) : n.add(uid); return n; });
  const allVisibleSelected = filtered.length > 0 && filtered.every((u) => selected.has(u.uid));

  const openDetail = async (uid: string) => {
    try { setDetail(await api(`/api/admin/users/${uid}`)); } catch (e: any) { setNotice({ type: 'error', text: e.message }); }
  };

  const exportCsv = async () => {
    try {
      const res = await authFetch('/api/admin/users/export.csv');
      if (!res.ok) throw new Error('Export failed');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = 'minenode-users.csv'; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) { setNotice({ type: 'error', text: e.message }); }
  };

  // ---- forms -------------------------------------------------------------------
  const CreateForm = () => {
    const [f, setF] = useState({ email: '', password: '', displayName: '', role: 'user', botLimit: 3, featureLimit: 5, emailVerified: true });
    return (
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api('/api/admin/users', 'POST', f), `Account ${f.email} created.`)) setModal(null);
      }}>
        <input className={inputCls} type="email" placeholder="Email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input className={inputCls} type="text" placeholder="Display name (optional)" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
        <input className={inputCls} type="password" placeholder="Temporary password (min 8 chars)" minLength={8} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <div className="grid grid-cols-3 gap-2">
          <label className="text-[11px] text-neutral-400">Role
            <select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              <option value="user">User</option>
              {actorIsPrimary && <option value="admin">Admin</option>}
            </select>
          </label>
          <label className="text-[11px] text-neutral-400">Bots
            <input className={inputCls} type="number" min={0} max={999} value={f.botLimit} onChange={(e) => setF({ ...f, botLimit: Number(e.target.value) })} />
          </label>
          <label className="text-[11px] text-neutral-400">Features
            <input className={inputCls} type="number" min={0} max={999} value={f.featureLimit} onChange={(e) => setF({ ...f, featureLimit: Number(e.target.value) })} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-xs text-neutral-300">
          <input type="checkbox" checked={f.emailVerified} onChange={(e) => setF({ ...f, emailVerified: e.target.checked })} /> Mark email as verified
        </label>
        <button disabled={busy} className={`${btnCls} w-full justify-center bg-emerald-400 text-neutral-950 border-emerald-400 font-semibold`}>Create account</button>
      </form>
    );
  };

  const EditForm = ({ user }: { user: ManagedUser }) => {
    const [f, setF] = useState({ displayName: user.displayName, role: user.role, botLimit: user.botLimit, featureLimit: user.featureLimit });
    const manageable = canManage(user);
    return (
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        const body: Record<string, unknown> = { displayName: f.displayName, botLimit: f.botLimit, featureLimit: f.featureLimit };
        if (manageable && f.role !== user.role) body.role = f.role;
        if (await act(() => api(`/api/admin/users/${user.uid}`, 'PATCH', body), 'User updated.')) setModal(null);
      }}>
        <div className="text-[11px] text-neutral-500 font-mono">{user.email}</div>
        <label className="text-[11px] text-neutral-400 block">Display name
          <input className={inputCls} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} maxLength={64} required />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="text-[11px] text-neutral-400">Role
            <select className={inputCls} disabled={!manageable} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as 'admin' | 'user' })}>
              <option value="user">User</option>
              <option value="admin" disabled={!actorIsPrimary}>Admin</option>
            </select>
          </label>
          <label className="text-[11px] text-neutral-400">Bot limit
            <input className={inputCls} type="number" min={0} max={999} value={f.botLimit} onChange={(e) => setF({ ...f, botLimit: Number(e.target.value) })} />
          </label>
          <label className="text-[11px] text-neutral-400">Feature limit
            <input className={inputCls} type="number" min={0} max={999} value={f.featureLimit} onChange={(e) => setF({ ...f, featureLimit: Number(e.target.value) })} />
          </label>
        </div>
        {!manageable && <p className="text-[11px] text-amber-400">Role changes are not allowed for this account (primary admin, yourself, or another admin).</p>}
        <button disabled={busy} className={`${btnCls} w-full justify-center bg-emerald-400 text-neutral-950 border-emerald-400 font-semibold`}>Save changes</button>
      </form>
    );
  };

  const SuspendForm = ({ user }: { user: ManagedUser }) => {
    const [reason, setReason] = useState('');
    return (
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api(`/api/admin/users/${user.uid}/suspend`, 'POST', { suspended: true, reason }), `${user.email} suspended and signed out.`)) setModal(null);
      }}>
        <p className="text-xs text-neutral-400">All of {user.email}'s bots are stopped immediately and they are signed out everywhere.</p>
        <input className={inputCls} placeholder="Reason (shown to the user)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <button disabled={busy} className={`${btnCls} w-full justify-center bg-red-500/10 border-red-500/30 text-red-300`}>Suspend account</button>
      </form>
    );
  };

  const DeleteForm = ({ user }: { user: ManagedUser }) => {
    const [confirm, setConfirm] = useState('');
    return (
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api(`/api/admin/users/${user.uid}`, 'DELETE', { confirmEmail: confirm }), `${user.email} deleted.`)) setModal(null);
      }}>
        <p className="text-xs text-red-300">This permanently deletes the account, all {user.botProfilesCount} bot profile(s), {user.featuresCount} feature(s) and stored credentials. It cannot be undone.</p>
        <input className={inputCls} placeholder={`Type ${user.email} to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <button disabled={busy || confirm.toLowerCase() !== user.email.toLowerCase()} className={`${btnCls} w-full justify-center bg-red-500/10 border-red-500/30 text-red-300`}>Delete permanently</button>
      </form>
    );
  };

  const BulkLimitsForm = () => {
    const [bots, setBots] = useState(3);
    const [feats, setFeats] = useState(5);
    return (
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api('/api/admin/users/bulk', 'POST', { uids: [...selected], action: 'set-limits', botLimit: bots, featureLimit: feats }), 'Limits updated.')) { setSelected(new Set()); setModal(null); }
      }}>
        <p className="text-xs text-neutral-400">Applies to {selected.size} selected user(s). Accounts you cannot manage are skipped.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] text-neutral-400">Bot limit<input className={inputCls} type="number" min={0} max={999} value={bots} onChange={(e) => setBots(Number(e.target.value))} /></label>
          <label className="text-[11px] text-neutral-400">Feature limit<input className={inputCls} type="number" min={0} max={999} value={feats} onChange={(e) => setFeats(Number(e.target.value))} /></label>
        </div>
        <button disabled={busy} className={`${btnCls} w-full justify-center bg-emerald-400 text-neutral-950 border-emerald-400 font-semibold`}>Apply</button>
      </form>
    );
  };

  const bulk = (action: 'suspend' | 'unsuspend') =>
    act(() => api('/api/admin/users/bulk', 'POST', { uids: [...selected], action, reason: action === 'suspend' ? 'Suspended by administrator' : undefined }), `${action === 'suspend' ? 'Suspended' : 'Reactivated'} selected users.`)
      .then(() => setSelected(new Set()));

  // ---- render ----------------------------------------------------------------------
  return (
    <div className="bg-[#121417] border border-neutral-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-800">
        <div>
          <h3 className="text-sm font-semibold text-white">User Management</h3>
          <span className="text-xs text-neutral-500">{filtered.length} of {users.length} users</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={ghost} onClick={load} title="Refresh"><RotateCw className="w-3.5 h-3.5" />Refresh</button>
          <button className={ghost} onClick={exportCsv}><Download className="w-3.5 h-3.5" />Export CSV</button>
          <button className={`${btnCls} bg-emerald-400 text-neutral-950 border-emerald-400 font-semibold`} onClick={() => setModal({ kind: 'create' })}><UserPlus className="w-3.5 h-3.5" />New user</button>
        </div>
      </div>

      {notice && (
        <div className={`p-2.5 rounded-lg text-xs flex items-center justify-between ${notice.type === 'error' ? 'bg-red-500/10 border border-red-500/20 text-red-300' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'}`}>
          <span>{notice.text}</span><button onClick={() => setNotice(null)} aria-label="Dismiss"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input className={`${inputCls} pl-8`} placeholder="Search name, email or ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className={`${inputCls} !w-auto`} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as any)}>
          <option value="all">All roles</option><option value="admin">Admins</option><option value="user">Users</option>
        </select>
        <select className={`${inputCls} !w-auto`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}>
          <option value="all">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option>
        </select>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-2.5 bg-neutral-900 border border-neutral-800 rounded-lg text-xs">
          <span className="text-neutral-300">{selected.size} selected</span>
          <button className={ghost} onClick={() => bulk('suspend')}><Ban className="w-3.5 h-3.5" />Suspend</button>
          <button className={ghost} onClick={() => bulk('unsuspend')}><CheckCircle2 className="w-3.5 h-3.5" />Reactivate</button>
          <button className={ghost} onClick={() => setModal({ kind: 'bulk-limits' })}><Pencil className="w-3.5 h-3.5" />Set limits</button>
          <button className={ghost} onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-neutral-800 text-neutral-500">
              <th className="pb-2 w-8"><input type="checkbox" aria-label="Select all" checked={allVisibleSelected} onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(filtered.filter(canManage).map((u) => u.uid)))} /></th>
              <th className="pb-2">User</th><th className="pb-2">Role</th><th className="pb-2">Bots</th><th className="pb-2">Features</th>
              <th className="pb-2">Last login</th><th className="pb-2">Status</th><th className="pb-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800/60">
            {loading && <tr><td colSpan={8} className="py-8 text-center text-neutral-500">Loading users…</td></tr>}
            {!loading && filtered.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-neutral-500">No users match your filters.</td></tr>}
            {filtered.map((u) => {
              const manageable = canManage(u);
              return (
                <tr key={u.uid} className="hover:bg-neutral-800/30">
                  <td className="py-3"><input type="checkbox" disabled={!manageable} checked={selected.has(u.uid)} onChange={() => toggleSelect(u.uid)} aria-label={`Select ${u.email}`} /></td>
                  <td className="py-3">
                    <button onClick={() => openDetail(u.uid)} className="text-left cursor-pointer">
                      <div className="font-semibold text-white flex items-center gap-1.5">
                        {u.displayName}
                        {u.isPrimaryAdmin && <Crown className="w-3 h-3 text-amber-400" aria-label="Primary administrator" />}
                        {u.emailVerified === false && <span className="text-[9px] text-amber-400 border border-amber-500/30 rounded px-1">unverified</span>}
                      </div>
                      <div className="text-[11px] text-neutral-500 font-mono">{u.email}</div>
                    </button>
                  </td>
                  <td className="py-3 capitalize text-neutral-300">{u.role}</td>
                  <td className="py-3 font-mono text-neutral-200">{u.activeBotsCount}/{u.botLimit}</td>
                  <td className="py-3 font-mono text-neutral-200">{u.featuresCount}/{u.featureLimit}</td>
                  <td className="py-3 text-neutral-400 whitespace-nowrap">{fmt(u.lastLoginAt)}</td>
                  <td className="py-3">
                    <span title={u.suspendReason} className={`px-2 py-0.5 rounded text-[10px] font-medium border ${u.isSuspended ? 'border-red-500/30 text-red-400 bg-red-500/10' : 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'}`}>
                      {u.isSuspended ? 'Suspended' : 'Active'}
                    </span>
                  </td>
                  <td className="py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button className={ghost} title="Edit" onClick={() => setModal({ kind: 'edit', user: u })}><Pencil className="w-3.5 h-3.5" /></button>
                      {manageable && (u.isSuspended
                        ? <button className={ghost} title="Reactivate" onClick={() => act(() => api(`/api/admin/users/${u.uid}/suspend`, 'POST', { suspended: false }), `${u.email} reactivated.`)}><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /></button>
                        : <button className={ghost} title="Suspend" onClick={() => setModal({ kind: 'suspend', user: u })}><Ban className="w-3.5 h-3.5 text-amber-400" /></button>)}
                      {(manageable || u.uid === currentUser?.uid) && !u.isPrimaryAdmin && (
                        <>
                          <button className={ghost} title="Generate password reset link" onClick={async () => { try { const r = await api(`/api/admin/users/${u.uid}/reset-password`, 'POST'); setModal({ kind: 'link', user: u, link: r.link }); } catch (e: any) { setNotice({ type: 'error', text: e.message }); } }}><KeyRound className="w-3.5 h-3.5" /></button>
                          <button className={ghost} title="Sign out everywhere" onClick={() => act(() => api(`/api/admin/users/${u.uid}/revoke-sessions`, 'POST'), `${u.email} signed out of all devices.`)}><LogOut className="w-3.5 h-3.5" /></button>
                        </>
                      )}
                      {manageable && u.emailVerified === false && <button className={ghost} title="Mark email verified" onClick={() => act(() => api(`/api/admin/users/${u.uid}/verify-email`, 'POST'), 'Email marked as verified.')}><MailCheck className="w-3.5 h-3.5" /></button>}
                      {u.activeBotsCount > 0 && <button className={ghost} title="Stop all bots" onClick={() => act(() => api(`/api/admin/users/${u.uid}/stop-bots`, 'POST'), `Stopped bots of ${u.email}.`)}><Square className="w-3.5 h-3.5 text-red-400" /></button>}
                      {manageable && <button className={ghost} title="Delete account" onClick={() => setModal({ kind: 'delete', user: u })}><Trash2 className="w-3.5 h-3.5 text-red-400" /></button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modal?.kind === 'create' && <Modal title="Create user" onClose={() => setModal(null)}><CreateForm /></Modal>}
      {modal?.kind === 'edit' && <Modal title="Edit user" onClose={() => setModal(null)}><EditForm user={modal.user} /></Modal>}
      {modal?.kind === 'suspend' && <Modal title={`Suspend ${modal.user.email}`} onClose={() => setModal(null)}><SuspendForm user={modal.user} /></Modal>}
      {modal?.kind === 'delete' && <Modal title={`Delete ${modal.user.email}`} onClose={() => setModal(null)}><DeleteForm user={modal.user} /></Modal>}
      {modal?.kind === 'bulk-limits' && <Modal title="Set limits for selection" onClose={() => setModal(null)}><BulkLimitsForm /></Modal>}
      {modal?.kind === 'link' && (
        <Modal title="Password reset link" onClose={() => setModal(null)}>
          <p className="text-xs text-neutral-400">Share this one-time link with {modal.user.email}. Anyone holding it can set a new password.</p>
          <textarea readOnly className={`${inputCls} h-24 font-mono`} value={modal.link} onFocus={(e) => e.currentTarget.select()} />
          <button className={`${ghost} w-full justify-center`} onClick={() => navigator.clipboard?.writeText(modal.link)}><Copy className="w-3.5 h-3.5" />Copy link</button>
        </Modal>
      )}

      {detail && (
        <Modal title={detail.displayName} onClose={() => setDetail(null)}>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 text-neutral-400">
              <div>Email<div className="text-neutral-200 font-mono break-all">{detail.email}</div></div>
              <div>User ID<div className="text-neutral-200 font-mono break-all">{detail.uid}</div></div>
              <div>Created<div className="text-neutral-200">{fmt(detail.createdAt)}</div></div>
              <div>Last login<div className="text-neutral-200">{fmt(detail.lastLoginAt)}</div></div>
              <div>Providers<div className="text-neutral-200">{detail.providers?.join(', ') || '—'}</div></div>
              <div>Role<div className="text-neutral-200 capitalize flex items-center gap-1">{detail.role === 'admin' ? <ShieldCheck className="w-3 h-3 text-emerald-400" /> : <ShieldOff className="w-3 h-3" />}{detail.role}</div></div>
            </div>
            {detail.isSuspended && <div className="p-2 rounded bg-red-500/10 border border-red-500/20 text-red-300">Suspended{detail.suspendReason ? `: ${detail.suspendReason}` : ''}</div>}
            <div>
              <div className="flex items-center gap-1.5 text-neutral-300 font-semibold mb-1"><Bot className="w-3.5 h-3.5" />Bots ({detail.bots.length})</div>
              {detail.bots.length === 0 ? <div className="text-neutral-500">None</div> : detail.bots.map((b) => (
                <div key={b.id} className="flex justify-between py-1 border-b border-neutral-800/60"><span className="text-neutral-200">{b.name} <span className="text-neutral-500 font-mono">{b.serverHost}:{b.serverPort}</span></span><span className="capitalize text-neutral-400">{b.status}</span></div>
              ))}
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-neutral-300 font-semibold mb-1"><Package className="w-3.5 h-3.5" />Features ({detail.features.length})</div>
              {detail.features.length === 0 ? <div className="text-neutral-500">None</div> : detail.features.map((f) => (
                <div key={f.id} className="flex justify-between py-1 border-b border-neutral-800/60"><span className="text-neutral-200">{f.name} <span className="text-neutral-500">v{f.version}</span></span><span className="uppercase text-neutral-400">{f.status}</span></div>
              ))}
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-neutral-300 font-semibold mb-1"><Activity className="w-3.5 h-3.5" />Recent activity</div>
              {detail.recentActivity.length === 0 ? <div className="text-neutral-500">No recent activity.</div> : (
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {detail.recentActivity.map((l) => <div key={l.id} className="text-neutral-400"><span className="text-neutral-600 font-mono">{new Date(l.timestamp).toLocaleString()}</span> {l.action} — {l.details}</div>)}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// The primary admin is identified by the server; the client only needs it to hide unavailable controls.
function users_isPrimary(email?: string) {
  const primary = (import.meta as any).env?.VITE_ADMIN_EMAIL || 'wingxmc26@gmail.com';
  return !!email && email.toLowerCase() === String(primary).toLowerCase();
}

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Ban, Bot, Cpu, FileText, Inbox, Layers, RotateCw, ShieldCheck, Square, ThumbsDown, ThumbsUp, Trash2, Users, Sliders } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useToast } from '../context/ToastContext.js';
import { AdminUsersPanel } from '../components/AdminUsersPanel.js';
import { ActivityLogPanel } from '../components/admin/ActivityLogPanel.js';
import { PlatformSettings } from '../components/admin/PlatformSettings.js';
import { SupportInbox } from '../components/admin/SupportInbox.js';
import { ConfirmDialog } from '../components/ui/Dialog.js';
import { formatDuration, plural } from '../lib/format.js';
import type { CustomFeature, WorkerMetrics } from '../types.js';

type TabId = 'overview' | 'users' | 'support' | 'bots' | 'features' | 'platform' | 'activity' | 'system';

interface Overview {
  totalUsers: number; suspendedUsers: number; adminUsers: number; totalProfiles: number;
  openSupportRequests: number; activeBots: number; runningBots: number; pendingFeatures: number;
  workerHealth: string;
}
interface ActiveBot { profileId: string; userId: string; username: string; host: string; port: number; status: string; uptime: number }

const STATUS_TONE: Record<CustomFeature['status'], string> = {
  approved: 'text-go border-go/30 bg-go/10',
  pending: 'text-warn border-warn/30 bg-warn/10',
  suspended: 'text-stop border-stop/30 bg-stop/10',
  private: 'text-ink-2 border-edge-2 bg-surface-2',
} as any;

function Stat({ label, value, sub, tone = 'text-ink', onClick }: { label: string; value: React.ReactNode; sub?: string; tone?: string; onClick?: () => void }) {
  const body = (
    <>
      <div className="text-[13px] text-ink-3">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
      {sub && <div className="mt-1 text-[13px] text-ink-3">{sub}</div>}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="bg-surface p-5 text-left hover:bg-surface-2">{body}</button>
  ) : (
    <div className="bg-surface p-5">{body}</div>
  );
}

export function AdminDashboard() {
  const { authFetch, isAdmin, account } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [allBots, setAllBots] = useState<ActiveBot[]>([]);
  const [features, setFeatures] = useState<CustomFeature[]>([]);
  const [metrics, setMetrics] = useState<WorkerMetrics | null>(null);
  const [stopping, setStopping] = useState<ActiveBot | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [ov, b, f, m] = await Promise.all([
        authFetch('/api/admin/overview'),
        authFetch('/api/admin/bots'),
        authFetch('/api/admin/features'),
        authFetch('/api/system/metrics'),
      ]);
      if (ov.ok) setOverview(await ov.json());
      if (b.ok) setAllBots(await b.json());
      if (f.ok) setFeatures(await f.json());
      if (m.ok) setMetrics(await m.json());
    } catch { /* keep the last numbers */ }
  }, [authFetch]);

  useEffect(() => {
    if (!isAdmin) return;
    void load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-stop/30 bg-stop/10 text-stop"><Ban className="h-6 w-6" /></div>
        <h2 className="text-xl font-bold text-ink">This page is for administrators</h2>
        <p className="mt-2 text-sm text-ink-2">Your account does not have admin access. If you need something changed, use Support in the top bar.</p>
      </div>
    );
  }

  const moderate = async (id: string, status: string, action?: string) => {
    const res = await authFetch(`/api/admin/features/${id}/moderate`, { method: 'POST', body: JSON.stringify({ status, action }) });
    if (res.ok) { toast.success(action === 'delete' ? 'Feature deleted' : 'Feature updated'); void load(); }
    else toast.error('The feature could not be updated');
  };

  const forceStop = async () => {
    if (!stopping) return;
    setBusy(true);
    const res = await authFetch(`/api/admin/bots/${stopping.profileId}/action`, { method: 'POST', body: JSON.stringify({ action: 'stop' }) });
    setBusy(false);
    if (res.ok) { toast.success('Bot stopped', stopping.username); setStopping(null); void load(); }
    else toast.error('The bot could not be stopped');
  };

  const openRequests = overview?.openSupportRequests ?? 0;
  const pending = features.filter((f) => f.status === 'pending').length;

  const tabs: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: Layers },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'support', label: 'Support', icon: Inbox, badge: openRequests || undefined },
    { id: 'bots', label: 'Running bots', icon: Bot },
    { id: 'features', label: 'Feature review', icon: ShieldCheck, badge: pending || undefined },
    { id: 'platform', label: 'Platform', icon: Sliders },
    { id: 'activity', label: 'Activity', icon: FileText },
    { id: 'system', label: 'System', icon: Cpu },
  ];

  return (
    <div className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">Administration</h1>
          <p className="mt-1 text-sm text-ink-2">Signed in as {account?.email}. Permissions are checked on the server for every action.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void load()}><RotateCw className="h-4 w-4" /> Refresh</button>
      </header>

      <div role="tablist" aria-label="Admin sections" className="mb-6 flex gap-1 overflow-x-auto border-b border-edge">
        {tabs.map((t) => {
          const active = tab === t.id;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`relative flex h-11 shrink-0 items-center gap-2 px-3.5 text-sm font-semibold transition-colors ${active ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}
            >
              <Icon className={`h-4 w-4 ${active ? 'text-go' : ''}`} />
              {t.label}
              {t.badge ? <span className="rounded-full bg-warn/15 px-1.5 text-[12px] font-bold tabular-nums text-warn" aria-label={`${t.badge} waiting`}>{t.badge}</span> : null}
              {active && <span aria-hidden="true" className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-go" />}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <section aria-label="Platform summary" className="panel grid grid-cols-2 gap-px overflow-hidden bg-edge md:grid-cols-4">
            <Stat label="Users" value={overview?.totalUsers ?? '—'} sub={overview ? `${overview.suspendedUsers} suspended, ${overview.adminUsers} admin` : undefined} />
            <Stat label="Bots running now" value={overview?.runningBots ?? '—'} tone="text-go" sub={overview ? `${overview.activeBots} sessions, ${overview.totalProfiles} profiles saved` : undefined} />
            <Stat label="Support requests" value={openRequests} tone={openRequests ? 'text-warn' : 'text-ink'} sub={openRequests ? 'Waiting for an answer' : 'Nothing waiting'} onClick={() => setTab('support')} />
            <Stat label="Features to review" value={pending} tone={pending ? 'text-warn' : 'text-ink'} sub={pending ? 'Submitted by users' : 'Nothing waiting'} onClick={() => setTab('features')} />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="panel p-5">
              <h2 className="text-sm font-semibold text-ink">Server</h2>
              <dl className="mt-3 divide-y divide-edge text-sm">
                <div className="flex justify-between py-2.5"><dt className="text-ink-3">Status</dt><dd className="font-semibold capitalize text-go">{metrics?.status ?? overview?.workerHealth ?? 'healthy'}</dd></div>
                <div className="flex justify-between py-2.5"><dt className="text-ink-3">Node.js</dt><dd className="font-mono text-ink-2">{metrics?.nodeVersion ?? '—'}</dd></div>
                <div className="flex justify-between py-2.5"><dt className="text-ink-3">Host</dt><dd className="font-mono text-ink-2">{metrics?.platform ?? '—'}</dd></div>
                <div className="flex justify-between py-2.5"><dt className="text-ink-3">Up for</dt><dd className="text-ink-2">{metrics ? formatDuration(metrics.workerUptime) : '—'}</dd></div>
              </dl>
            </section>
            <section className="panel p-5">
              <h2 className="text-sm font-semibold text-ink">Needs you</h2>
              <ul className="mt-3 space-y-2 text-sm">
                <li className="flex items-center justify-between gap-3 rounded-lg bg-ground/50 px-3 py-2.5">
                  <span className="text-ink-2">{openRequests ? `${plural(openRequests, 'support request')} waiting` : 'No support requests waiting'}</span>
                  {openRequests > 0 && <button type="button" className="font-semibold text-info hover:underline" onClick={() => setTab('support')}>Open inbox</button>}
                </li>
                <li className="flex items-center justify-between gap-3 rounded-lg bg-ground/50 px-3 py-2.5">
                  <span className="text-ink-2">{pending ? `${plural(pending, 'feature')} waiting for review` : 'No features waiting for review'}</span>
                  {pending > 0 && <button type="button" className="font-semibold text-info hover:underline" onClick={() => setTab('features')}>Review</button>}
                </li>
                <li className="flex items-center justify-between gap-3 rounded-lg bg-ground/50 px-3 py-2.5">
                  <span className="text-ink-2">Announcement and maintenance mode</span>
                  <button type="button" className="font-semibold text-info hover:underline" onClick={() => setTab('platform')}>Open settings</button>
                </li>
              </ul>
            </section>
          </div>
        </div>
      )}

      {tab === 'users' && <AdminUsersPanel />}

      {tab === 'support' && <SupportInbox onChanged={load} />}

      {tab === 'bots' && (
        <section className="panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-edge px-4 py-3">
            <h2 className="text-sm font-semibold text-ink">Running bots across the platform</h2>
            <span className="text-[13px] text-ink-3">{plural(allBots.length, 'session')}</span>
          </div>
          {allBots.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-ink-3">No bot is connected right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-edge text-[13px] text-ink-3">
                    <th className="px-4 py-2.5 font-medium">In-game name</th>
                    <th className="px-4 py-2.5 font-medium">Server</th>
                    <th className="px-4 py-2.5 font-medium">Owner</th>
                    <th className="px-4 py-2.5 font-medium">State</th>
                    <th className="px-4 py-2.5 font-medium">Connected for</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge">
                  {allBots.map((b) => (
                    <tr key={b.profileId} className="hover:bg-surface-2/50">
                      <td className="px-4 py-3 font-mono font-semibold text-ink">{b.username}</td>
                      <td className="px-4 py-3 font-mono text-ink-2">{b.host}:{b.port}</td>
                      <td className="px-4 py-3 font-mono text-[13px] text-ink-3">{b.userId.slice(0, 10)}…</td>
                      <td className="px-4 py-3 capitalize text-ink-2">{b.status}</td>
                      <td className="px-4 py-3 tabular-nums text-ink-2">{formatDuration(b.uptime)}</td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setStopping(b)}><Square className="h-3.5 w-3.5" /> Force stop</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'features' && (
        <section className="panel">
          <div className="flex items-center justify-between border-b border-edge px-4 py-3">
            <h2 className="text-sm font-semibold text-ink">Feature packages</h2>
            <span className="text-[13px] text-ink-3">{plural(features.length, 'package')}</span>
          </div>
          {features.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-ink-3">No feature packages yet.</p>
          ) : (
            <ul className="divide-y divide-edge">
              {features.map((f) => (
                <li key={f.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-sm font-semibold text-ink">{f.name}</span>
                      <span className="font-mono text-[12px] text-ink-3">v{f.version}</span>
                      <span className="text-[13px] text-ink-3">by {f.authorEmail}</span>
                    </div>
                    <p className="mt-1 text-[13px] text-ink-2">{f.description}</p>
                    <p className="mt-1 font-mono text-[12px] text-ink-3">Permissions: {f.permissions.length ? f.permissions.join(', ') : 'none'}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[12px] font-semibold capitalize ${STATUS_TONE[f.status] ?? ''}`}>{f.status}</span>
                    {f.status !== 'approved' && <button type="button" className="btn btn-icon btn-sm btn-secondary" title="Approve for the public directory" aria-label={`Approve ${f.name}`} onClick={() => moderate(f.id, 'approved')}><ThumbsUp className="h-4 w-4 text-go" /></button>}
                    {f.status !== 'suspended' && <button type="button" className="btn btn-icon btn-sm btn-secondary" title="Suspend this feature" aria-label={`Suspend ${f.name}`} onClick={() => moderate(f.id, 'suspended')}><ThumbsDown className="h-4 w-4 text-warn" /></button>}
                    <button type="button" className="btn btn-icon btn-sm btn-danger" title="Delete this feature" aria-label={`Delete ${f.name}`} onClick={() => moderate(f.id, '', 'delete')}><Trash2 className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'platform' && <PlatformSettings />}

      {tab === 'activity' && <ActivityLogPanel />}

      {tab === 'system' && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="panel p-5">
              <div className="text-[13px] text-ink-3">CPU load (1-minute average)</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{metrics?.cpuUsagePercent ?? 0}%</div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-edge-2"><div className="h-full rounded-full bg-go" style={{ width: `${Math.min(100, metrics?.cpuUsagePercent ?? 0)}%` }} /></div>
            </div>
            <div className="panel p-5">
              <div className="text-[13px] text-ink-3">Memory</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{metrics?.ramUsageMb ?? 0} <span className="text-sm font-medium text-ink-3">of {metrics?.totalRamMb ?? 0} MB</span></div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-edge-2"><div className="h-full rounded-full bg-info" style={{ width: `${metrics?.totalRamMb ? Math.min(100, ((metrics.ramUsageMb ?? 0) / metrics.totalRamMb) * 100) : 0}%` }} /></div>
            </div>
            <div className="panel p-5">
              <div className="text-[13px] text-ink-3">Active bots</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{metrics?.activeBots ?? allBots.length}</div>
              <div className="mt-1 text-[13px] text-ink-3">Process up for {metrics ? formatDuration(metrics.workerUptime) : '—'}</div>
            </div>
          </div>
          <section className="panel max-w-3xl p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><Activity className="h-4 w-4 text-ink-3" /> How access is protected</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Every admin action needs a signed-in session that the server checks against the user directory each time. The primary administrator (the verified ADMIN_EMAIL address) cannot be demoted, suspended or deleted. Other administrators are managed under Users.
            </p>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={!!stopping}
        title={`Stop ${stopping?.username ?? 'this bot'}?`}
        body="The bot leaves its server right away. Its owner is not asked first, and an automatic reconnect does not apply to a forced stop."
        confirmLabel="Force stop"
        busy={busy}
        onCancel={() => setStopping(null)}
        onConfirm={forceStop}
      />
    </div>
  );
}

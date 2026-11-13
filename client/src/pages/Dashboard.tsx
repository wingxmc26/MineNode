import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { useBotStatusFeed } from '../lib/socket';
import type { Bot, BotStatus } from '../lib/types';
import { BarChart, Button, Card, Empty, ErrorState, Icon, PageHeader, Skeleton, Stat, StatusBadge } from '../components/ui';

export default function Dashboard() {
  const { profile } = useAuth();
  const stats = useAsync(() => api<{ total: number; online: number; connecting: number; errored: number; activity: { day: string; events: number; errors: number }[] }>('/bots/stats'), []);
  const bots = useAsync(() => api<{ bots: Bot[] }>('/bots'), []);
  const [live, setLive] = useState<Record<string, BotStatus>>({});
  useBotStatusFeed((p) => { setLive((m) => ({ ...m, [p.botId]: p.status })); stats.reload(true); });

  const list = useMemo(() => (bots.data?.bots ?? []).map((b) => ({ ...b, status: live[b.id] ?? b.status })), [bots.data, live]);
  const limits = profile!.limits;

  return (
    <>
      <PageHeader title={`Hi, ${profile!.user.displayName.split(' ')[0]}`} subtitle="Here's what your bots are doing." actions={<Link to="/app/bots" className="btn btn-primary"><Icon name="plus" className="h-4 w-4" />New bot</Link>} />

      {stats.error ? <ErrorState message={stats.error} onRetry={stats.reload} /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.loading || !stats.data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />) : (
            <>
              <Stat label="Bot profiles" value={stats.data.total} sub={`of ${limits.maxBots} allowed`} icon="bot" />
              <Stat label="Online" value={list.filter((b) => b.status === 'online').length} sub={`of ${limits.maxRunningBots} running slots`} icon="bolt" tone="green" />
              <Stat label="Connecting" value={list.filter((b) => b.status === 'connecting' || b.status === 'reconnecting').length} icon="refresh" tone="amber" />
              <Stat label="Errors" value={list.filter((b) => b.status === 'error').length} icon="alert" tone="red" />
            </>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-extrabold">Recorded activity · 7 days</h2><span className="text-xs text-slate-400"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-cyan-300" />events <span className="ml-2 mr-1 inline-block h-2 w-2 rounded-full bg-rose-400" />errors</span></div>
          {stats.loading || !stats.data ? <Skeleton className="h-40" /> : stats.data.activity.every((d) => !d.events) ? <p className="py-10 text-center text-sm text-slate-400">No activity recorded yet. Start a bot to see connection events here.</p> : <BarChart data={stats.data.activity.map((d) => ({ label: d.day.slice(5), a: d.events, b: d.errors }))} />}
        </Card>
        <Card>
          <h2 className="mb-3 font-extrabold">Your plan</h2>
          <div className="text-2xl font-extrabold text-gradient">{profile!.user.planName}</div>
          <ul className="mt-3 space-y-1.5 text-sm text-slate-300">
            <li>{limits.maxBots} bot profiles</li><li>{limits.maxRunningBots} running at once</li><li>{limits.maxInstalledFeatures} installed features</li>
          </ul>
          <Link to="/app/plans" className="btn mt-4 w-full">Compare plans</Link>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-extrabold">Your bots</h2>
      {bots.loading ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        : bots.error ? <ErrorState message={bots.error} onRetry={bots.reload} />
        : list.length === 0 ? <Empty icon="bot" title="No bots yet" text="Create your first bot profile to get started." action={<Link to="/app/bots" className="btn btn-primary">Create a bot</Link>} />
        : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.slice(0, 6).map((b) => (
          <Link key={b.id} to={`/app/bots/${b.id}`} className="glass glass-hover block p-4">
            <div className="flex items-center justify-between gap-2"><span className="truncate font-extrabold">{b.name}</span><StatusBadge status={b.status} /></div>
            <div className="mt-1 truncate text-xs text-slate-400">{b.host}:{b.port} · {b.username}</div>
          </Link>))}</div>}
      <span className="hidden"><Button>.</Button></span>
    </>
  );
}

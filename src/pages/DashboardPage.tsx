import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Plus, Square, Download, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useBot } from '../context/BotContext.js';
import { useToast } from '../context/ToastContext.js';
import { useUI } from '../context/UIContext.js';
import { ConfirmDialog } from '../components/ui/Dialog.js';
import { firstName, greeting, plural } from '../lib/format.js';
import type { BotProfile } from '../types.js';
import { BotDrawer, type DrawerTab, type DrawerTarget } from '../components/dashboard/BotDrawer.js';
import { FleetStrip } from '../components/dashboard/FleetStrip.js';
import { FleetList } from '../components/dashboard/FleetList.js';
import { ActivityFeed } from '../components/dashboard/ActivityFeed.js';
import { EmptyFleet, SetupChecklist } from '../components/dashboard/Onboarding.js';
import type { RowActions } from '../components/dashboard/FleetRow.js';
import { countGroups, groupOf, type Filter, type SortKey, type ViewMode } from '../components/dashboard/fleet.js';

interface DashboardPageProps {
  setCurrentTab: (tab: string) => void;
}

const store = {
  get<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
    try { const v = localStorage.getItem(key); return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback; } catch { return fallback; }
  },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};

type DrawerState = (DrawerTarget & { nonce: number }) | null;

export function DashboardPage({ setCurrentTab }: DashboardPageProps) {
  const { account, currentUser, authFetch } = useAuth();
  const importInput = useRef<HTMLInputElement>(null);
  const {
    profiles, activeStates, fleetStats, startBot, stopBot, restartBot, duplicateProfile, deleteProfile,
    bulkAction, setSelectedProfileId, refreshFleetStats,
  } = useBot();
  const { pendingAction, consumeAction, openSupport } = useUI();
  const toast = useToast();

  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSortState] = useState<SortKey>(() => store.get('mn.fleet.sort', ['status', 'name', 'availability'] as const, 'status'));
  const [view, setViewState] = useState<ViewMode>(() => store.get('mn.fleet.view', ['list', 'grid'] as const, 'list'));
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [deleteTarget, setDeleteTarget] = useState<BotProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmStopAll, setConfirmStopAll] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const setSort = (s: SortKey) => { setSortState(s); store.set('mn.fleet.sort', s); };
  const setView = (v: ViewMode) => { setViewState(v); store.set('mn.fleet.view', v); };

  const openDrawer = useCallback((id: string | null, tab?: DrawerTab) => setDrawer((d) => ({ id, tab, nonce: (d?.nonce ?? 0) + 1 })), []);
  const closeDrawer = useCallback(() => setDrawer(null), []);

  // Things other parts of the app ask this page to do (command palette: "New bot", "Open <bot>").
  useEffect(() => {
    if (!pendingAction) return;
    const a = consumeAction();
    if (!a) return;
    if (a.type === 'new-bot') openDrawer(null, 'settings');
    else if (a.type === 'open-bot') openDrawer(a.id, a.tab ?? 'overview');
  }, [pendingAction, consumeAction, openDrawer]);

  useEffect(() => { void refreshFleetStats(); }, [refreshFleetStats]);

  const statusOf = useCallback((id: string) => activeStates[id]?.status, [activeStates]);
  const counts = useMemo(() => countGroups(profiles, statusOf), [profiles, statusOf]);
  const statList = useMemo(() => profiles.map((p) => fleetStats[p.id]).filter(Boolean), [profiles, fleetStats]);
  const changeKey = useMemo(() => profiles.map((p) => `${p.id}:${activeStates[p.id]?.status ?? ''}`).join('|'), [profiles, activeStates]);

  const withBusy = async (id: string, fn: () => Promise<void>) => {
    setBusy((b) => ({ ...b, [id]: true }));
    try { await fn(); } finally { setBusy((b) => ({ ...b, [id]: false })); }
  };

  const failure = (title: string, message: string) => {
    const limit = /limit/i.test(message) && /bot/i.test(message);
    toast.toast({
      title,
      description: message,
      tone: 'error',
      action: limit ? { label: 'Ask for more slots', onClick: () => openSupport({ type: 'bot_limit' }) } : undefined,
    });
  };

  const actions: RowActions = {
    open: (id, tab) => openDrawer(id, tab),
    start: (p) => withBusy(p.id, async () => {
      const r = await startBot(p);
      if (!r.success) return failure(`${p.name} did not start`, r.message);
      if (p.authType === 'microsoft') {
        toast.info(`Starting ${p.name}`, 'Sign in with Microsoft to let it join. The code is in the overview.');
        openDrawer(p.id, 'overview');
      } else {
        toast.success(`Starting ${p.name}`);
      }
    }),
    stop: (p) => withBusy(p.id, async () => {
      const r = await stopBot(p.id);
      r.success ? toast.success(`${p.name} stopped`) : failure(`${p.name} did not stop`, r.message);
    }),
    restart: (p) => withBusy(p.id, async () => {
      const r = await restartBot(p);
      r.success ? toast.success(`Restarting ${p.name}`) : failure(`${p.name} did not restart`, r.message);
    }),
    console: (p) => { setSelectedProfileId(p.id); setCurrentTab('control-panel'); },
    duplicate: (p) => withBusy(p.id, async () => {
      try {
        const id = await duplicateProfile(p.id);
        toast.success(`Copied ${p.name}`, 'The copy is stopped. Change what you need, then start it.');
        openDrawer(id, 'settings');
      } catch (e: any) {
        failure('Could not duplicate the bot', e?.message || 'Try again in a moment.');
      }
    }),
    remove: (p) => setDeleteTarget(p),
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteProfile(deleteTarget.id);
      toast.success(`${deleteTarget.name} deleted`);
      if (drawer?.id === deleteTarget.id) closeDrawer();
      setDeleteTarget(null);
    } catch (e: any) {
      failure('Could not delete the bot', e?.message || 'Try again in a moment.');
    } finally {
      setDeleting(false);
    }
  };

  const runBulk = async (action: 'start' | 'stop') => {
    const ids = profiles.filter((p) => (groupOf(statusOf(p.id)) === 'running') === (action === 'stop')).map((p) => p.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    const r = await bulkAction(action, ids);
    setBulkBusy(false);
    if (!r.success) return failure(action === 'start' ? 'Could not start the bots' : 'Could not stop the bots', r.message);
    const ok = r.results.filter((x) => x.ok).length;
    const bad = r.results.filter((x) => !x.ok);
    const verb = action === 'start' ? 'Started' : 'Stopped';
    if (bad.length === 0) toast.success(`${verb} ${plural(ok, 'bot')}`);
    else toast.toast({
      title: `${verb} ${ok} of ${r.results.length}`,
      description: bad[0].message || 'Some bots could not be changed.',
      tone: 'warning',
      action: /limit/i.test(bad[0].message || '') ? { label: 'Ask for more slots', onClick: () => openSupport({ type: 'bot_limit' }) } : undefined,
    });
  };

  const checklist = {
    created: profiles.length > 0,
    started: statList.some((s) => s.sessions > 0) || counts.running > 0,
    scheduled: profiles.some((p) => p.schedule?.enabled),
    alerts: profiles.some((p) => p.notifications?.discordEnabled),
  };
  const openFirst = (tab: DrawerTab) => { if (profiles[0]) openDrawer(profiles[0].id, tab); };
  const exportConfigs = async () => { try { const r=await authFetch('/api/profiles/export'); if(!r.ok)throw new Error('Export failed'); const blob=await r.blob(); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='minenode-bot-configs.json'; a.click(); URL.revokeObjectURL(url); toast.success('Bot configurations exported'); } catch(e:any){toast.error(e.message||'Could not export configurations');} };
  const importConfigs = async (file?:File) => { if(!file)return; try { const parsed=JSON.parse(await file.text()); const r=await authFetch('/api/profiles/import',{method:'POST',body:JSON.stringify(parsed)}); const d=await r.json(); if(!r.ok)throw new Error(d.error||'Import failed'); toast.success('Configuration import finished',`${d.results?.filter((x:any)=>x.success).length||0} imported`); window.location.reload(); } catch(e:any){toast.error(e.message||'Could not import configurations');} finally { if(importInput.current)importInput.current.value=''; } };


  const total = profiles.length;
  const summary =
    total === 0 ? 'Add a bot to get started.'
    : counts.attention > 0 ? `${plural(counts.attention, 'bot')} ${counts.attention === 1 ? 'needs' : 'need'} attention.`
    : counts.running === total ? (total === 1 ? 'Your bot is running.' : 'All bots are running.')
    : counts.running === 0 ? 'Nothing is running right now.'
    : `${counts.running} of ${total} bots running.`;

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
            {greeting()}, {firstName(account?.displayName ?? currentUser?.displayName, account?.email ?? currentUser?.email)}
          </h1>
          <p className="mt-1 text-sm text-ink-2" aria-live="polite">{summary}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={importInput} type="file" accept="application/json,.json" className="hidden" onChange={e=>void importConfigs(e.target.files?.[0])}/>
          <button type="button" className="btn btn-secondary" onClick={()=>void exportConfigs()}><Download className="h-4 w-4"/>Export</button>
          <button type="button" className="btn btn-secondary" onClick={()=>importInput.current?.click()}><Upload className="h-4 w-4"/>Import</button>
          {total > 1 && (
            <>
              <button type="button" className="btn btn-secondary" disabled={bulkBusy || counts.running === total} onClick={() => runBulk('start')}>
                <Play className="h-4 w-4" /> Start all
              </button>
              <button type="button" className="btn btn-secondary" disabled={bulkBusy || counts.running === 0} onClick={() => setConfirmStopAll(true)}>
                <Square className="h-4 w-4" /> Stop all
              </button>
            </>
          )}
          {total > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => openDrawer(null, 'settings')}>
              <Plus className="h-4 w-4" /> New bot
            </button>
          )}
        </div>
      </header>

      {total === 0 ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <EmptyFleet onCreate={() => openDrawer(null, 'settings')} />
          <SetupChecklist state={checklist} onCreate={() => openDrawer(null, 'settings')} onOpenFirst={openFirst} />
        </div>
      ) : (
        <div className="space-y-6">
          <FleetStrip total={total} counts={counts} stats={statList} />
          <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_360px] 2xl:items-start">
            <FleetList
              profiles={profiles}
              states={activeStates}
              stats={fleetStats}
              busy={busy}
              counts={counts}
              query={query}
              setQuery={setQuery}
              filter={filter}
              setFilter={setFilter}
              sort={sort}
              setSort={setSort}
              view={view}
              setView={setView}
              actions={actions}
            />
            <aside className="grid items-start gap-6 lg:grid-cols-2 2xl:grid-cols-1">
              <SetupChecklist state={checklist} onCreate={() => openDrawer(null, 'settings')} onOpenFirst={openFirst} />
              <ActivityFeed changeKey={changeKey} onOpenBot={(id) => openDrawer(id, 'overview')} />
            </aside>
          </div>
        </div>
      )}

      {drawer && (
        <BotDrawer
          key={`${drawer.id ?? 'new'}-${drawer.nonce}`}
          target={drawer}
          onClose={closeDrawer}
          onCreated={(id) => openDrawer(id, 'overview')}
          onDuplicated={(id) => openDrawer(id, 'settings')}
          setCurrentTab={setCurrentTab}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete ${deleteTarget?.name ?? 'this bot'}?`}
        body={
          <>
            {deleteTarget && groupOf(statusOf(deleteTarget.id)) === 'running' ? 'The bot is running and will be stopped. ' : ''}
            Its settings, schedule, saved password, webhook and availability history are removed. This cannot be undone.
          </>
        }
        confirmLabel="Delete bot"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
      <ConfirmDialog
        open={confirmStopAll}
        title={`Stop ${plural(counts.running, 'running bot')}?`}
        body="Every bot that is running or connecting disconnects from its server. Bots on a schedule start again at their next window."
        confirmLabel="Stop all"
        busy={bulkBusy}
        onCancel={() => setConfirmStopAll(false)}
        onConfirm={async () => { await runBulk('stop'); setConfirmStopAll(false); }}
      />
    </div>
  );
}

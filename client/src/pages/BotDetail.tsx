import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { fmtDate, fmtDuration, fmtTime, useAsync } from '../lib/hooks';
import { useLiveBot } from '../lib/socket';
import type { Bot, Installed } from '../lib/types';
import { Badge, Button, Card, Empty, ErrorState, Icon, Modal, PageHeader, Skeleton, Stat, StatusBadge, Tabs, Toggle, cx, useConfirm, useToast } from '../components/ui';
import { BotForm } from './Bots';
import { FeatureConfigEditor } from './Marketplace';

type Tab = 'overview' | 'console' | 'chat' | 'players' | 'inventory' | 'monitoring' | 'features' | 'logs';

const dash = (v: unknown, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);
const num1 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3 border-b border-white/5 py-2 text-sm last:border-0"><span className="text-slate-400">{k}</span><span className="text-right font-bold tabular-nums">{v}</span></div>;
}

export default function BotDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const bot = useAsync(() => api<{ bot: Bot }>(`/bots/${id}`), [id]);
  const live = useLiveBot(id);
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(false);

  if (bot.loading) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-48" /></div>;
  if (bot.error || !bot.data) return <ErrorState message={bot.error ?? 'Bot not found'} onRetry={bot.reload} />;
  const b = bot.data.bot;
  const status = live.connected ? live.status : b.status;
  const t = live.telemetry;
  const active = status !== 'offline' && status !== 'error';

  const act = async (a: 'start' | 'stop' | 'restart') => {
    setBusy(a);
    try { await api(`/bots/${b.id}/${a}`, { method: 'POST' }); toast.success(a === 'stop' ? 'Bot stopped' : a === 'start' ? 'Starting bot…' : 'Restarting bot…'); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  };
  const del = async () => {
    if (!(await confirm({ title: 'Delete bot?', message: `"${b.name}" and its logs and installed features will be permanently deleted.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await api(`/bots/${b.id}`, { method: 'DELETE' }); toast.success('Bot deleted'); nav('/app/bots'); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <>
      <Link to="/app/bots" className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-slate-400 hover:text-white"><Icon name="chevron" className="h-4 w-4 rotate-90" />All bots</Link>
      <PageHeader
        title={b.name}
        subtitle={`${b.host}:${b.port} · ${b.username} · v${t?.server.version ?? b.version}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={status} />
            {active ? <Button onClick={() => act('stop')} loading={busy === 'stop'}><Icon name="stop" className="h-4 w-4" />Stop</Button> : <Button variant="primary" onClick={() => act('start')} loading={busy === 'start'}><Icon name="play" className="h-4 w-4" />Start</Button>}
            <Button onClick={() => act('restart')} loading={busy === 'restart'}><Icon name="refresh" className="h-4 w-4" />Restart</Button>
            <Button onClick={() => setEditing(true)}><Icon name="edit" className="h-4 w-4" />Edit</Button>
            <Button variant="danger" onClick={del} aria-label="Delete bot"><Icon name="trash" className="h-4 w-4" /></Button>
          </div>
        }
      />
      {!live.connected && <div className="glass mb-4 !border-amber-400/30 px-4 py-2 text-sm text-amber-200">Live connection lost — reconnecting. Values below may be out of date.</div>}
      {status === 'error' && (t?.diagnostics.lastError ?? b.lastError) && <div role="alert" className="mb-4 rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200"><b>Connection error:</b> {(t?.diagnostics.lastError ?? b.lastError)!.message}</div>}
      {status === 'reconnecting' && (t?.diagnostics.nextReconnectAt ?? b.nextReconnectAt) && <div className="glass mb-4 px-4 py-2 text-sm text-slate-300">Reconnecting at {fmtTime((t?.diagnostics.nextReconnectAt ?? b.nextReconnectAt)!)} (attempt {t?.diagnostics.attempts ?? '?'}).</div>}

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Overview', icon: 'home' }, { id: 'console', label: 'Console', icon: 'list' }, { id: 'chat', label: 'Chat', icon: 'chat' },
        { id: 'players', label: 'Players', icon: 'users' }, { id: 'inventory', label: 'Inventory', icon: 'box' }, { id: 'monitoring', label: 'Monitoring', icon: 'chart' },
        { id: 'features', label: 'Features', icon: 'store' }, { id: 'logs', label: 'Saved logs', icon: 'server' },
      ]} />

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Uptime" value={status === 'online' ? fmtDuration(t?.uptimeSec ?? 0) : '—'} icon="bolt" />
            <Stat label="Ping" value={dash(t?.ping, ' ms')} icon="chart" tone="green" />
            <Stat label="Health" value={dash(num1(t?.health), ' / 20')} icon="alert" tone="red" />
            <Stat label="Food" value={dash(t?.food, ' / 20')} icon="box" tone="amber" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h3 className="mb-2 font-extrabold">Position</h3>
              <Row k="Coordinates" v={t?.position ? `${Math.floor(t.position.x)}, ${Math.floor(t.position.y)}, ${Math.floor(t.position.z)}` : '—'} />
              <Row k="Dimension" v={dash(t?.dimension)} />
              <Row k="Game mode" v={dash(t?.gameMode)} />
              <Row k="On ground" v={t?.onGround === null || t?.onGround === undefined ? '—' : t.onGround ? 'Yes' : 'No'} />
              <Row k="XP level" v={dash(t?.level)} />
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 font-extrabold">Server</h3>
              <Row k="Address" v={`${b.host}:${b.port}`} />
              <Row k="Version" v={dash(t?.server.version)} />
              <Row k="Brand" v={dash(t?.server.serverBrand)} />
              <Row k="Difficulty" v={dash(t?.server.difficulty)} />
              <Row k="Players" v={t?.server.onlinePlayers != null ? `${t.server.onlinePlayers}${t.server.maxPlayers ? ` / ${t.server.maxPlayers}` : ''}` : '—'} />
            </Card>
          </div>
          <Card className="p-4">
            <h3 className="mb-2 font-extrabold">Automation activity</h3>
            {t ? (
              <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-3">
                <Row k="Meals eaten" v={t.automation.meals} /><Row k="Fish caught" v={t.automation.catches} /><Row k="Attacks" v={t.automation.attacks} />
                <Row k="Armor equips" v={t.automation.armorEquips} /><Row k="Totem equips" v={t.automation.totemEquips} /><Row k="AFK actions" v={t.automation.afkActions} />
              </div>
            ) : <p className="text-sm text-slate-400">Start the bot to see automation activity.</p>}
          </Card>
        </div>
      )}

      {tab === 'console' && <Console logs={live.logs} />}
      {tab === 'chat' && <ChatPanel botId={b.id} chat={live.chat} canSend={status === 'online'} />}

      {tab === 'players' && (
        <Card className="p-4">
          {!t || !t.players.length ? <Empty icon="users" title="No player data" text={status === 'online' ? 'No players reported by the server.' : 'The bot must be online to list players.'} /> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="py-2">Player</th><th>Ping</th><th>Game mode</th><th>Position</th></tr></thead>
              <tbody>{t.players.map((p) => <tr key={p.username} className="border-t border-white/5"><td className="py-2 font-bold">{p.username}</td><td>{dash(p.ping, ' ms')}</td><td>{dash(p.gamemode)}</td><td className="tabular-nums">{p.position ? `${Math.floor(p.position.x)}, ${Math.floor(p.position.y)}, ${Math.floor(p.position.z)}` : <span className="text-slate-500">not in range</span>}</td></tr>)}</tbody></table></div>
          )}
        </Card>
      )}

      {tab === 'inventory' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="mb-2 font-extrabold">Equipment</h3>
            {t ? <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-3">{(['hand', 'offhand', 'head', 'chest', 'legs', 'feet'] as const).map((k) => <Row key={k} k={k} v={t.equipment[k] ?? 'empty'} />)}</div> : <p className="text-sm text-slate-400">Bot is offline.</p>}
          </Card>
          <Card className="p-4">
            <h3 className="mb-3 font-extrabold">Inventory</h3>
            {!t || !t.inventory.length ? <p className="text-sm text-slate-400">{t ? 'Inventory is empty.' : 'Bot is offline.'}</p> : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{t.inventory.map((i) => <div key={`${i.slot}`} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm"><div className="truncate font-bold">{i.displayName}</div><div className="text-xs text-slate-400">×{i.count} · slot {i.slot}</div></div>)}</div>
            )}
          </Card>
        </div>
      )}

      {tab === 'monitoring' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <h3 className="mb-1 font-extrabold">Movement & packet sync</h3>
            <p className="mb-2 text-xs text-slate-400">Measured from the bot's own connection.</p>
            <Row k="Position corrections (last min)" v={t?.monitoring.positionCorrectionsLastMin ?? '—'} />
            <Row k="Position corrections (session)" v={t?.monitoring.positionCorrectionsTotal ?? '—'} />
            <Row k="Packets / sec (inbound)" v={t ? t.monitoring.packetsPerSec : '—'} />
            <Row k="Respawn grace remaining" v={t ? `${t.monitoring.graceRemainingSec}s` : '—'} />
          </Card>
          <Card className="p-4">
            <div className="mb-1 flex items-center justify-between"><h3 className="font-extrabold">Anti-cheat risk</h3>{t && <Badge tone={t.monitoring.antiCheatRisk.level === 'low' ? 'green' : t.monitoring.antiCheatRisk.level === 'elevated' ? 'amber' : 'red'}>{t.monitoring.antiCheatRisk.level}</Badge>}</div>
            {t ? <><p className="mb-2 text-xs text-slate-400">{t.monitoring.antiCheatRisk.basis}</p>{t.monitoring.antiCheatRisk.factors.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{t.monitoring.antiCheatRisk.factors.map((f) => <li key={f}>{f}</li>)}</ul> : <p className="text-sm text-slate-300">No risk factors observed.</p>}</> : <p className="text-sm text-slate-400">Bot is offline.</p>}
          </Card>
          <Card className="p-4">
            <h3 className="mb-2 font-extrabold">Kicks</h3>
            <Row k="Kicks this session" v={t?.monitoring.kicks ?? '—'} />
            <Row k="Last kick" v={t?.monitoring.lastKick ? `${t.monitoring.lastKick.reason} (${fmtDate(t.monitoring.lastKick.at)})` : 'none'} />
            <Row k="Cooldown after kick" v={`${b.reconnect.kickCooldownSec}s`} />
          </Card>
          <Card className="p-4">
            <h3 className="mb-2 font-extrabold">Connection diagnostics</h3>
            <Row k="Last connect time" v={dash(t?.diagnostics.lastConnectMs, ' ms')} />
            <Row k="Last ping" v={dash(t?.diagnostics.lastPingMs, ' ms')} />
            <Row k="Resolved version" v={dash(t?.diagnostics.resolvedVersion)} />
            <Row k="Attempts" v={dash(t?.diagnostics.attempts)} />
            <Row k="Last online" v={b.lastOnlineAt ? fmtDate(b.lastOnlineAt) : '—'} />
          </Card>
          <Card className="p-4 lg:col-span-2">
            <h3 className="mb-2 font-extrabold">Reconnect history</h3>
            {!t?.reconnectHistory.length ? <p className="text-sm text-slate-400">No reconnects in this session.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="py-2">When</th><th>Attempt</th><th>Delay</th><th>Reason</th></tr></thead>
                <tbody>{[...t.reconnectHistory].reverse().map((r, i) => <tr key={i} className="border-t border-white/5"><td className="py-2">{fmtDate(r.at)}</td><td>{r.attempt}</td><td>{r.delaySec}s</td><td className="text-slate-300">{r.reason}</td></tr>)}</tbody></table></div>
            )}
          </Card>
        </div>
      )}

      {tab === 'features' && <BotFeatures botId={b.id} />}
      {tab === 'logs' && <SavedLogs botId={b.id} />}

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit bot" wide>
        {editing && <BotForm bot={b} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); bot.reload(true); }} />}
      </Modal>
    </>
  );
}

function Console({ logs }: { logs: { t: number; level: string; msg: string }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [logs]);
  const color = { info: 'text-slate-200', warn: 'text-amber-300', error: 'text-rose-300', debug: 'text-slate-500' } as Record<string, string>;
  return (
    <Card className="p-0">
      <div ref={ref} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} className="h-[28rem] overflow-y-auto p-4 font-mono text-xs leading-relaxed" role="log" aria-live="polite">
        {!logs.length && <p className="text-slate-500">No log output yet. Start the bot to see activity.</p>}
        {logs.map((l, i) => <div key={i} className={cx('break-words', color[l.level])}><span className="text-slate-500">{fmtTime(l.t)}</span> <span className="uppercase text-slate-500">{l.level}</span> {l.msg}</div>)}
      </div>
    </Card>
  );
}

function ChatPanel({ botId, chat, canSend }: { botId: string; chat: { t: number; kind: string; text: string }[]; canSend: boolean }) {
  const toast = useToast();
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }); }, [chat]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msg.trim()) return;
    setSending(true);
    try { await api(`/bots/${botId}/chat`, { method: 'POST', body: { message: msg } }); setMsg(''); } catch (er) { toast.error(errMsg(er)); } finally { setSending(false); }
  };
  return (
    <Card className="p-0">
      <div ref={ref} className="h-[24rem] space-y-1 overflow-y-auto p-4 text-sm" role="log" aria-live="polite">
        {!chat.length && <p className="text-slate-500">No chat messages yet.</p>}
        {chat.map((c, i) => <div key={i} className={cx('break-words', c.kind === 'self' && 'text-cyan-300', c.kind === 'system' && 'text-slate-400 italic')}><span className="mr-2 text-xs text-slate-500">{fmtTime(c.t)}</span>{c.text}</div>)}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-white/10 p-3">
        <input className="input" maxLength={256} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={canSend ? 'Send a chat message or /command' : 'Bot must be online to chat'} disabled={!canSend} aria-label="Chat message" />
        <Button variant="primary" type="submit" loading={sending} disabled={!canSend || !msg.trim()}>Send</Button>
      </form>
    </Card>
  );
}

function SavedLogs({ botId }: { botId: string }) {
  const { data, loading, error, reload } = useAsync(() => api<{ logs: { id: string; level: string; message: string; at: number }[] }>(`/bots/${botId}/logs?limit=200`), [botId]);
  if (loading) return <Skeleton className="h-64" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between"><h3 className="font-extrabold">Persisted activity log</h3><Button size="sm" onClick={() => reload(true)}><Icon name="refresh" className="h-3.5 w-3.5" />Refresh</Button></div>
      {!data!.logs.length ? <p className="text-sm text-slate-400">No saved entries yet.</p> : <div className="max-h-96 overflow-y-auto font-mono text-xs">{data!.logs.map((l) => <div key={l.id} className="border-b border-white/5 py-1"><span className="text-slate-500">{fmtDate(l.at)}</span> <span className={l.level === 'error' ? 'text-rose-300' : l.level === 'warn' ? 'text-amber-300' : 'text-slate-300'}>{l.message}</span></div>)}</div>}
    </Card>
  );
}

function BotFeatures({ botId }: { botId: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload, setData } = useAsync(() => api<{ installed: Installed[] }>(`/installed?botId=${botId}`), [botId]);
  const [cfg, setCfg] = useState<Installed | null>(null);
  if (loading) return <Skeleton className="h-40" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const toggle = async (i: Installed, enabled: boolean) => {
    try { const r = await api<{ installed: Installed }>(`/installed/${i.id}`, { method: 'PATCH', body: { enabled } }); setData((d) => d && { installed: d.installed.map((x) => (x.id === i.id ? r.installed : x)) }); } catch (e) { toast.error(errMsg(e)); }
  };
  const remove = async (i: Installed) => {
    if (!(await confirm({ title: 'Uninstall feature?', message: `Remove "${i.feature?.name ?? 'feature'}" from this bot?`, confirmLabel: 'Uninstall', danger: true }))) return;
    try { await api(`/installed/${i.id}`, { method: 'DELETE' }); setData((d) => d && { installed: d.installed.filter((x) => x.id !== i.id) }); toast.success('Feature uninstalled'); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <>
      {!data!.installed.length ? <Empty icon="store" title="No features installed" text="Install features from the marketplace to extend this bot." action={<Link to="/app/marketplace" className="btn btn-primary">Browse marketplace</Link>} /> : (
        <div className="grid gap-3 md:grid-cols-2">{data!.installed.map((i) => (
          <Card key={i.id} className="p-4">
            <div className="flex items-start justify-between gap-2"><div><div className="font-extrabold">{i.feature?.name ?? 'Removed feature'}</div><div className="text-xs text-slate-400">v{i.feature?.version} · {i.feature?.kind}</div></div><Toggle checked={i.enabled} onChange={(v) => toggle(i, v)} label="" /></div>
            <div className="mt-3 flex gap-2"><Button size="sm" onClick={() => setCfg(i)} disabled={!i.feature}>Configure</Button><Button size="sm" variant="danger" onClick={() => remove(i)}>Uninstall</Button></div>
          </Card>
        ))}</div>
      )}
      <Modal open={!!cfg} onClose={() => setCfg(null)} title={`Configure ${cfg?.feature?.name ?? ''}`}>
        {cfg && cfg.feature && <FeatureConfigEditor kind={cfg.feature.kind} value={cfg.config} submitLabel="Save settings" onCancel={() => setCfg(null)} onSubmit={async (config) => {
          const r = await api<{ installed: Installed }>(`/installed/${cfg.id}`, { method: 'PATCH', body: { config } });
          setData((d) => d && { installed: d.installed.map((x) => (x.id === cfg.id ? r.installed : x)) });
          toast.success('Settings saved'); setCfg(null);
        }} />}
      </Modal>
    </>
  );
}

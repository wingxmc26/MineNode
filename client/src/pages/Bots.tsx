import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useAsync, useDebounced } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { useBotStatusFeed } from '../lib/socket';
import { DEFAULT_AUTOMATION, DEFAULT_RECONNECT, type AutomationCfg, type Bot, type BotStatus, type ReconnectCfg } from '../lib/types';
import { Button, Empty, ErrorState, Field, Icon, Modal, PageHeader, Skeleton, StatusBadge, Toggle, useConfirm, useToast, cx } from '../components/ui';

export function BotForm({ bot, onSaved, onClose }: { bot?: Bot; onSaved: (b: Bot) => void; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: bot?.name ?? '', host: bot?.host ?? '', port: bot?.port ?? 25565, version: bot?.version ?? 'auto', username: bot?.username ?? '' });
  const [rc, setRc] = useState<ReconnectCfg>(bot?.reconnect ?? DEFAULT_RECONNECT);
  const [au, setAu] = useState<AutomationCfg>(bot?.automation ?? DEFAULT_AUTOMATION);
  const [pw, setPw] = useState('');
  const [clearPw, setClearPw] = useState(false);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const num = (v: string, d: number) => (v === '' ? d : Number(v));
  const setA = <K extends keyof AutomationCfg>(k: K, v: Partial<AutomationCfg[K]> | AutomationCfg[K]) => setAu((a) => ({ ...a, [k]: typeof v === 'object' ? { ...(a[k] as object), ...(v as object) } : v }));

  const save = async () => {
    setErr(''); setBusy(true);
    try {
      const body: any = { ...f, port: Number(f.port), reconnect: rc, automation: au };
      if (clearPw) body.authmePassword = '';
      else if (pw) body.authmePassword = pw;
      const r = bot ? await api<{ bot: Bot; needsRestart: boolean }>(`/bots/${bot.id}`, { method: 'PATCH', body }) : await api<{ bot: Bot; needsRestart?: boolean }>('/bots', { method: 'POST', body });
      toast.success(bot ? (r.needsRestart ? 'Saved. Restart the bot to apply connection changes.' : 'Bot updated') : 'Bot created');
      onSaved(r.bot);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      {err && <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{err}</div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Profile name"><input className="input" maxLength={32} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="AFK farm" /></Field>
        <Field label="Bot username" hint="3–16 letters, numbers, underscores."><input className="input" maxLength={16} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="MineNodeBot" /></Field>
        <Field label="Server address"><input className="input" value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} placeholder="play.example.com" autoCapitalize="none" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Port"><input className="input" type="number" min={1} max={65535} value={f.port} onChange={(e) => setF({ ...f, port: num(e.target.value, 25565) })} /></Field>
          <Field label="Version" hint="'auto' detects it."><input className="input" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} placeholder="auto" /></Field>
        </div>
      </div>

      <div className="glass space-y-4 p-4">
        <h3 className="text-sm font-extrabold">Automation</h3>
        <Toggle label="Auto Eat" description="Eat safe food when hunger drops below the threshold." checked={au.autoEat.enabled} onChange={(v) => setA('autoEat', { enabled: v })} />
        {au.autoEat.enabled && <Field label={`Eat when food is below ${au.autoEat.hungerThreshold}/20`}><input type="range" min={1} max={19} className="w-full accent-cyan-400" value={au.autoEat.hungerThreshold} onChange={(e) => setA('autoEat', { hungerThreshold: Number(e.target.value) })} /></Field>}
        <Toggle label="Auto Armor" description="Equip the best armor found in the inventory." checked={au.autoArmor.enabled} onChange={(v) => setA('autoArmor', { enabled: v })} />
        <Toggle label="Auto Totem" description="Keep a Totem of Undying in the off-hand." checked={au.autoTotem.enabled} onChange={(v) => setA('autoTotem', { enabled: v })} />
        <Toggle label="AFK Anti-Kick" description="Small randomized look/jump/walk actions at intervals." checked={au.antiAfk.enabled} onChange={(v) => setA('antiAfk', { enabled: v })} />
        {au.antiAfk.enabled && <div className="grid grid-cols-2 gap-3"><Field label="Min interval (s)"><input className="input" type="number" min={5} max={600} value={au.antiAfk.minIntervalSec} onChange={(e) => setA('antiAfk', { minIntervalSec: num(e.target.value, 20) })} /></Field><Field label="Max interval (s)"><input className="input" type="number" min={5} max={900} value={au.antiAfk.maxIntervalSec} onChange={(e) => setA('antiAfk', { maxIntervalSec: num(e.target.value, 60) })} /></Field></div>}
        <Toggle label="Guard Mode" description="Attack hostile mobs that come within range." checked={au.guardMode.enabled} onChange={(v) => setA('guardMode', { enabled: v })} />
        {au.guardMode.enabled && <Field label={`Range: ${au.guardMode.range} blocks`}><input type="range" min={2} max={6} step={0.5} className="w-full accent-cyan-400" value={au.guardMode.range} onChange={(e) => setA('guardMode', { range: Number(e.target.value) })} /></Field>}
        <Toggle label="Auto Fish" description="Cast and reel in near water. Needs a fishing rod." checked={au.autoFish.enabled} onChange={(v) => setA('autoFish', { enabled: v })} />
        <Toggle label="AuthMe auto-login" description="Answer /register and /login prompts." checked={au.authMe.enabled} onChange={(v) => setA('authMe', { enabled: v })} />
        {au.authMe.enabled && (
          <Field label="AuthMe password" hint={bot?.hasAuthmePassword && !clearPw ? 'A password is saved. Type a new one to replace it.' : 'Stored server-side and never sent back to the browser.'}>
            <div className="flex gap-2"><input className="input" type="password" autoComplete="new-password" maxLength={64} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={bot?.hasAuthmePassword ? '••••••••' : 'Password'} />{bot?.hasAuthmePassword && <Button type="button" size="sm" onClick={() => setClearPw((c) => !c)}>{clearPw ? 'Keep' : 'Remove'}</Button>}</div>
          </Field>
        )}
        <Toggle label="Upload session logs" description="Save the log to Cloud Storage when a session ends (only if storage is configured on the server)." checked={au.uploadLogs} onChange={(v) => setA('uploadLogs', v)} />
      </div>

      <button type="button" className="flex items-center gap-2 text-sm font-bold text-cyan-300" onClick={() => setAdv((a) => !a)}><Icon name="chevron" className={cx('h-4 w-4 transition-transform', adv && 'rotate-180')} />Reconnect & movement settings</button>
      {adv && (
        <div className="glass space-y-4 p-4">
          <Toggle label="Auto reconnect" checked={rc.enabled} onChange={(v) => setRc({ ...rc, enabled: v })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Base delay (s)"><input className="input" type="number" min={3} max={3600} value={rc.delaySec} onChange={(e) => setRc({ ...rc, delaySec: num(e.target.value, 15) })} /></Field>
            <Field label="Max delay (s)"><input className="input" type="number" min={3} max={7200} value={rc.maxDelaySec} onChange={(e) => setRc({ ...rc, maxDelaySec: num(e.target.value, 300) })} /></Field>
            <Field label="Max attempts" hint="0 = unlimited"><input className="input" type="number" min={0} max={1000} value={rc.maxAttempts} onChange={(e) => setRc({ ...rc, maxAttempts: num(e.target.value, 0) })} /></Field>
            <Field label="Wait after kick (s)"><input className="input" type="number" min={0} max={3600} value={rc.kickCooldownSec} onChange={(e) => setRc({ ...rc, kickCooldownSec: num(e.target.value, 30) })} /></Field>
          </div>
          <Toggle label="Exponential backoff" description="Double the delay after each failed attempt." checked={rc.backoff} onChange={(v) => setRc({ ...rc, backoff: v })} />
          <hr className="border-white/10" />
          <Toggle label="Humanized movement" description="Smooth, randomized looking and timing." checked={au.humanize.enabled} onChange={(v) => setA('humanize', { enabled: v })} />
          {au.humanize.enabled && <div className="grid grid-cols-2 gap-3"><Field label="Look steps"><input className="input" type="number" min={1} max={20} value={au.humanize.lookSteps} onChange={(e) => setA('humanize', { lookSteps: num(e.target.value, 6) })} /></Field><Field label="Timing jitter (%)"><input className="input" type="number" min={0} max={50} value={au.humanize.jitterPct} onChange={(e) => setA('humanize', { jitterPct: num(e.target.value, 20) })} /></Field></div>}
          <Field label="Respawn grace period (s)" hint="Automation pauses this long after spawning/respawning."><input className="input" type="number" min={0} max={30} value={au.respawnGraceSec} onChange={(e) => setAu({ ...au, respawnGraceSec: num(e.target.value, 5) })} /></Field>
        </div>
      )}
      <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{bot ? 'Save changes' : 'Create bot'}</Button></div>
    </div>
  );
}

export default function Bots() {
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const { data, loading, error, reload, setData } = useAsync(() => api<{ bots: Bot[] }>('/bots'), []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | BotStatus>('all');
  const [editing, setEditing] = useState<Bot | 'new' | null>(params.get('new') ? 'new' : null);
  const [busy, setBusy] = useState<string | null>(null);
  const dq = useDebounced(q);
  const patch = (id: string, p: Partial<Bot>) => setData((d) => d && { bots: d.bots.map((b) => (b.id === id ? { ...b, ...p } : b)) });
  useBotStatusFeed((p) => patch(p.botId, { status: p.status, nextReconnectAt: p.nextReconnectAt }));

  const list = useMemo(() => (data?.bots ?? []).filter((b) => (filter === 'all' || b.status === filter) && `${b.name} ${b.host} ${b.username}`.toLowerCase().includes(dq.toLowerCase())), [data, filter, dq]);

  const act = async (b: Bot, a: 'start' | 'stop' | 'restart') => {
    setBusy(b.id + a);
    try { const r = await api<{ bot: Bot }>(`/bots/${b.id}/${a}`, { method: 'POST' }); patch(b.id, r.bot); toast.success(a === 'stop' ? 'Bot stopped' : a === 'start' ? 'Starting bot…' : 'Restarting bot…'); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };
  const del = async (b: Bot) => {
    if (!(await confirm({ title: 'Delete bot?', message: `"${b.name}" will be stopped and permanently deleted, including its logs and installed features.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await api(`/bots/${b.id}`, { method: 'DELETE' }); setData((d) => d && { bots: d.bots.filter((x) => x.id !== b.id) }); toast.success('Bot deleted'); } catch (e) { toast.error(errMsg(e)); }
  };
  const closeForm = () => { setEditing(null); if (params.get('new')) setParams({}); };
  const atLimit = (data?.bots.length ?? 0) >= (profile?.limits.maxBots ?? 1);

  return (
    <>
      <PageHeader title="My Bots" subtitle={`${data?.bots.length ?? 0} of ${profile!.limits.maxBots} profiles used`} actions={<Button variant="primary" onClick={() => (atLimit ? toast.error('You reached your plan’s bot limit. See Plans to upgrade.') : setEditing('new'))}><Icon name="plus" className="h-4 w-4" />New bot</Button>} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1"><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input !pl-10" placeholder="Search name, host or username" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bots" /></div>
        <select className="input sm:w-48" value={filter} onChange={(e) => setFilter(e.target.value as any)} aria-label="Filter by status"><option value="all">All statuses</option>{['online', 'connecting', 'reconnecting', 'offline', 'error'].map((s) => <option key={s} value={s} className="capitalize">{s}</option>)}</select>
      </div>

      {loading ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44" />)}</div>
        : error ? <ErrorState message={error} onRetry={reload} />
        : !data!.bots.length ? <Empty icon="bot" title="Create your first bot" text="A bot profile stores the server, username and automation settings." action={<Button variant="primary" onClick={() => setEditing('new')}>New bot</Button>} />
        : !list.length ? <Empty icon="search" title="No matching bots" text="Try a different search or filter." />
        : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map((b) => {
          const active = b.status !== 'offline' && b.status !== 'error';
          return (
            <div key={b.id} className="glass glass-hover flex flex-col p-4">
              <div className="flex items-start justify-between gap-2"><Link to={`/app/bots/${b.id}`} className="min-w-0"><div className="truncate text-lg font-extrabold hover:text-cyan-300">{b.name}</div><div className="truncate text-xs text-slate-400">{b.host}:{b.port} · v{b.version}</div></Link><StatusBadge status={b.status} /></div>
              {b.status === 'error' && b.lastError && <p className="mt-2 line-clamp-2 text-xs text-rose-300">{b.lastError.message}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {active ? <Button size="sm" loading={busy === b.id + 'stop'} onClick={() => act(b, 'stop')}><Icon name="stop" className="h-3.5 w-3.5" />Stop</Button> : <Button size="sm" variant="primary" loading={busy === b.id + 'start'} onClick={() => act(b, 'start')}><Icon name="play" className="h-3.5 w-3.5" />Start</Button>}
                <Button size="sm" loading={busy === b.id + 'restart'} onClick={() => act(b, 'restart')}><Icon name="refresh" className="h-3.5 w-3.5" />Restart</Button>
                <Button size="sm" onClick={() => setEditing(b)} aria-label="Edit"><Icon name="edit" className="h-3.5 w-3.5" /></Button>
                <Button size="sm" variant="danger" onClick={() => del(b)} aria-label="Delete"><Icon name="trash" className="h-3.5 w-3.5" /></Button>
              </div>
            </div>
          );
        })}</div>}

      <Modal open={!!editing} onClose={closeForm} title={editing === 'new' ? 'New bot' : 'Edit bot'} wide>
        {editing && <BotForm key={editing === 'new' ? 'new' : editing.id} bot={editing === 'new' ? undefined : editing} onClose={closeForm} onSaved={(b) => { closeForm(); reload(true); void b; }} />}
      </Modal>

      {/* Mobile floating action button */}
      <button className="btn btn-primary fixed bottom-5 right-5 z-20 !h-14 !w-14 !rounded-full !p-0 shadow-glow sm:hidden" aria-label="New bot" onClick={() => (atLimit ? toast.error('You reached your plan’s bot limit.') : setEditing('new'))}><Icon name="plus" className="h-6 w-6" /></button>
    </>
  );
}

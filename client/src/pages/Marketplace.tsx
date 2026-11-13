import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useAsync, useDebounced } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import type { Bot, Feature, Installed } from '../lib/types';
import { Badge, Button, Card, Empty, ErrorState, Field, Icon, Modal, PageHeader, Skeleton, Tabs, Toggle, useConfirm, useToast } from '../components/ui';

interface Meta { categories: { slug: string; name: string }[]; kinds: { kind: string; label: string; description: string }[] }

const DEFAULTS: Record<string, any> = {
  'chat-responder': { rules: [{ match: 'hello', reply: 'Hi there!', caseSensitive: false }], cooldownSec: 5 },
  'interval-message': { message: '/spawn', everySec: 300 },
  'join-greeter': { message: 'Welcome, {player}!', cooldownSec: 30 },
  'spawn-command': { commands: ['/home'], delaySec: 3 },
};
export const defaultConfigFor = (kind: string) => JSON.parse(JSON.stringify(DEFAULTS[kind] ?? {}));

/** Structured editor for the (validated, declarative) feature kinds. The server re-validates everything. */
export function FeatureConfigEditor({ kind, value, onSubmit, onCancel, submitLabel }: { kind: string; value: any; onSubmit: (c: any) => Promise<void>; onCancel: () => void; submitLabel: string }) {
  const [c, setC] = useState<any>(() => JSON.parse(JSON.stringify(value ?? defaultConfigFor(kind))));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const n = (v: string, d: number) => (v === '' ? d : Number(v));
  const save = async () => { setErr(''); setBusy(true); try { await onSubmit(c); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  return (
    <div className="space-y-4">
      {err && <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{err}</div>}
      {kind === 'chat-responder' && (
        <>
          {c.rules.map((r: any, i: number) => (
            <div key={i} className="glass space-y-3 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="When chat contains"><input className="input" maxLength={64} value={r.match} onChange={(e) => setC({ ...c, rules: c.rules.map((x: any, j: number) => (j === i ? { ...x, match: e.target.value } : x)) })} /></Field>
                <Field label="Reply with"><input className="input" maxLength={200} value={r.reply} onChange={(e) => setC({ ...c, rules: c.rules.map((x: any, j: number) => (j === i ? { ...x, reply: e.target.value } : x)) })} /></Field>
              </div>
              <div className="flex items-center justify-between"><Toggle label="Case sensitive" checked={r.caseSensitive} onChange={(v) => setC({ ...c, rules: c.rules.map((x: any, j: number) => (j === i ? { ...x, caseSensitive: v } : x)) })} />{c.rules.length > 1 && <Button size="sm" variant="danger" onClick={() => setC({ ...c, rules: c.rules.filter((_: any, j: number) => j !== i) })}>Remove</Button>}</div>
            </div>
          ))}
          {c.rules.length < 20 && <Button size="sm" onClick={() => setC({ ...c, rules: [...c.rules, { match: '', reply: '', caseSensitive: false }] })}><Icon name="plus" className="h-4 w-4" />Add rule</Button>}
          <Field label="Cooldown (seconds)"><input className="input" type="number" min={2} max={3600} value={c.cooldownSec} onChange={(e) => setC({ ...c, cooldownSec: n(e.target.value, 5) })} /></Field>
        </>
      )}
      {kind === 'interval-message' && (
        <>
          <Field label="Message or command"><input className="input" maxLength={200} value={c.message} onChange={(e) => setC({ ...c, message: e.target.value })} /></Field>
          <Field label="Every (seconds)" hint="30 – 86400"><input className="input" type="number" min={30} max={86400} value={c.everySec} onChange={(e) => setC({ ...c, everySec: n(e.target.value, 300) })} /></Field>
        </>
      )}
      {kind === 'join-greeter' && (
        <>
          <Field label="Greeting" hint="Use {player} for the player's name."><input className="input" maxLength={200} value={c.message} onChange={(e) => setC({ ...c, message: e.target.value })} /></Field>
          <Field label="Cooldown (seconds)"><input className="input" type="number" min={5} max={3600} value={c.cooldownSec} onChange={(e) => setC({ ...c, cooldownSec: n(e.target.value, 30) })} /></Field>
        </>
      )}
      {kind === 'spawn-command' && (
        <>
          {c.commands.map((cmd: string, i: number) => (
            <div key={i} className="flex gap-2"><input className="input" maxLength={200} value={cmd} aria-label={`Command ${i + 1}`} onChange={(e) => setC({ ...c, commands: c.commands.map((x: string, j: number) => (j === i ? e.target.value : x)) })} />{c.commands.length > 1 && <Button variant="danger" onClick={() => setC({ ...c, commands: c.commands.filter((_: string, j: number) => j !== i) })} aria-label="Remove command"><Icon name="x" className="h-4 w-4" /></Button>}</div>
          ))}
          {c.commands.length < 5 && <Button size="sm" onClick={() => setC({ ...c, commands: [...c.commands, ''] })}><Icon name="plus" className="h-4 w-4" />Add command</Button>}
          <Field label="Delay after spawn (seconds)"><input className="input" type="number" min={0} max={60} value={c.delaySec} onChange={(e) => setC({ ...c, delaySec: n(e.target.value, 3) })} /></Field>
        </>
      )}
      <div className="flex justify-end gap-2"><Button onClick={onCancel}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{submitLabel}</Button></div>
    </div>
  );
}

const statusTone = { approved: 'green', pending: 'amber', rejected: 'red' } as const;
const compatText = (f: Feature) => (f.compatibility.mcVersions === 'all' ? 'All Minecraft versions' : f.compatibility.mcVersions.join(', '));
const compatible = (f: Feature, bot: Bot) => f.compatibility.mcVersions === 'all' || bot.version === 'auto' || f.compatibility.mcVersions.some((v) => bot.version === v || bot.version.startsWith(v + '.'));

export default function Marketplace() {
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();
  const [tab, setTab] = useState<'browse' | 'installed' | 'mine'>('browse');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('popular');
  const dq = useDebounced(q);
  const meta = useAsync(() => api<Meta>('/features/meta'), []);
  const list = useAsync(() => api<{ features: Feature[] }>(`/features?q=${encodeURIComponent(dq)}&category=${encodeURIComponent(category)}&sort=${sort}`), [dq, category, sort]);
  const bots = useAsync(() => api<{ bots: Bot[] }>('/bots'), []);
  const installed = useAsync(() => api<{ installed: Installed[] }>('/installed'), []);
  const mine = useAsync(() => api<{ features: Feature[] }>('/features/mine'), []);
  const [detail, setDetail] = useState<Feature | null>(null);
  const [installing, setInstalling] = useState<Feature | null>(null);
  const [creating, setCreating] = useState(false);
  const [cfgInst, setCfgInst] = useState<Installed | null>(null);

  const botName = (id: string) => bots.data?.bots.find((b) => b.id === id)?.name ?? 'Unknown bot';
  const catName = (slug: string) => meta.data?.categories.find((c) => c.slug === slug)?.name ?? slug;
  const installedCount = (fid: string) => installed.data?.installed.filter((i) => i.featureId === fid).length ?? 0;

  const toggleInst = async (i: Installed, enabled: boolean) => {
    try { await api(`/installed/${i.id}`, { method: 'PATCH', body: { enabled } }); installed.reload(true); } catch (e) { toast.error(errMsg(e)); }
  };
  const uninstall = async (i: Installed) => {
    if (!(await confirm({ title: 'Uninstall feature?', message: `Remove "${i.feature?.name}" from ${botName(i.botId)}?`, confirmLabel: 'Uninstall', danger: true }))) return;
    try { await api(`/installed/${i.id}`, { method: 'DELETE' }); toast.success('Feature uninstalled'); installed.reload(true); list.reload(true); } catch (e) { toast.error(errMsg(e)); }
  };
  const delMine = async (f: Feature) => {
    if (!(await confirm({ title: 'Delete submission?', message: `"${f.name}" will be deleted.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await api(`/features/${f.id}`, { method: 'DELETE' }); toast.success('Deleted'); mine.reload(true); } catch (e) { toast.error(errMsg(e)); }
  };

  const used = useMemo(() => installed.data?.installed.length ?? 0, [installed.data]);

  return (
    <>
      <PageHeader title="Feature Marketplace" subtitle={`${used} of ${profile!.limits.maxInstalledFeatures} installs used`} actions={<Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" className="h-4 w-4" />Create feature</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'browse', label: 'Browse', icon: 'store' }, { id: 'installed', label: `Installed (${used})`, icon: 'check' }, { id: 'mine', label: 'My features', icon: 'user' }]} />

      {tab === 'browse' && (
        <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1"><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input !pl-10" placeholder="Search features" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search features" /></div>
            <select className="input sm:w-48" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"><option value="">All categories</option>{meta.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
            <select className="input sm:w-40" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="popular">Popular</option><option value="new">Newest</option><option value="name">Name</option></select>
          </div>
          {list.loading ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>
            : list.error ? <ErrorState message={list.error} onRetry={list.reload} />
            : !list.data!.features.length ? <Empty icon="store" title="No features found" text="Try another search or category." />
            : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.data!.features.map((f) => (
              <Card key={f.id} hover className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-2"><button className="text-left text-lg font-extrabold hover:text-cyan-300" onClick={() => setDetail(f)}>{f.name}</button>{f.featured && <Badge tone="cyan">Featured</Badge>}</div>
                <div className="mt-1 flex flex-wrap gap-1.5"><Badge>{catName(f.category)}</Badge><Badge>v{f.version}</Badge></div>
                <p className="mt-2 line-clamp-3 flex-1 text-sm text-slate-300">{f.description}</p>
                <div className="mt-3 flex items-center justify-between"><span className="text-xs text-slate-400">{f.installCount} installs · {f.authorName}</span><Button size="sm" variant="primary" onClick={() => setInstalling(f)}>{installedCount(f.id) ? 'Install again' : 'Install'}</Button></div>
              </Card>
            ))}</div>}
        </>
      )}

      {tab === 'installed' && (
        installed.loading ? <Skeleton className="h-40" /> : installed.error ? <ErrorState message={installed.error} onRetry={installed.reload} />
        : !installed.data!.installed.length ? <Empty icon="box" title="Nothing installed yet" text="Install a feature on one of your bots." action={<Button variant="primary" onClick={() => setTab('browse')}>Browse features</Button>} />
        : <div className="grid gap-3 md:grid-cols-2">{installed.data!.installed.map((i) => (
          <Card key={i.id} className="p-4">
            <div className="flex items-start justify-between gap-2"><div><div className="font-extrabold">{i.feature?.name ?? 'Removed feature'}</div><div className="text-xs text-slate-400">on <Link className="text-cyan-300 hover:underline" to={`/app/bots/${i.botId}`}>{botName(i.botId)}</Link> · v{i.feature?.version}</div></div><Toggle checked={i.enabled} onChange={(v) => toggleInst(i, v)} /></div>
            <div className="mt-3 flex gap-2"><Button size="sm" disabled={!i.feature} onClick={() => setCfgInst(i)}>Configure</Button><Button size="sm" variant="danger" onClick={() => uninstall(i)}>Uninstall</Button></div>
          </Card>
        ))}</div>
      )}

      {tab === 'mine' && (
        mine.loading ? <Skeleton className="h-40" /> : mine.error ? <ErrorState message={mine.error} onRetry={mine.reload} />
        : !mine.data!.features.length ? <Empty icon="edit" title="No custom features" text="Create a declarative feature. It becomes public after an admin approves it; you can install it on your own bots right away." action={<Button variant="primary" onClick={() => setCreating(true)}>Create feature</Button>} />
        : <div className="grid gap-3 md:grid-cols-2">{mine.data!.features.map((f) => (
          <Card key={f.id} className="p-4">
            <div className="flex items-start justify-between gap-2"><div className="font-extrabold">{f.name}</div><Badge tone={statusTone[f.status]}>{f.status}</Badge></div>
            <p className="mt-1 line-clamp-2 text-sm text-slate-300">{f.description}</p>
            {f.reviewNote && <p className="mt-2 text-xs text-amber-300">Reviewer note: {f.reviewNote}</p>}
            <div className="mt-3 flex gap-2"><Button size="sm" variant="primary" onClick={() => setInstalling(f)}>Install on my bot</Button>{f.status !== 'approved' && <Button size="sm" variant="danger" onClick={() => delMine(f)}>Delete</Button>}</div>
          </Card>
        ))}</div>
      )}

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.name ?? ''}>
        {detail && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-300">{detail.description}</p>
            <div className="grid grid-cols-2 gap-2">
              <div><div className="text-xs text-slate-400">Category</div><b>{catName(detail.category)}</b></div>
              <div><div className="text-xs text-slate-400">Version</div><b>{detail.version}</b></div>
              <div><div className="text-xs text-slate-400">Type</div><b>{meta.data?.kinds.find((k) => k.kind === detail.kind)?.label ?? detail.kind}</b></div>
              <div><div className="text-xs text-slate-400">Author</div><b>{detail.authorName}</b></div>
              <div className="col-span-2"><div className="text-xs text-slate-400">Compatibility</div><b>{compatText(detail)}</b></div>
            </div>
            <div className="flex justify-end"><Button variant="primary" onClick={() => { setInstalling(detail); setDetail(null); }}>Install</Button></div>
          </div>
        )}
      </Modal>

      <Modal open={!!installing} onClose={() => setInstalling(null)} title={`Install ${installing?.name ?? ''}`}>
        {installing && <InstallFlow feature={installing} bots={bots.data?.bots ?? []} existing={installed.data?.installed ?? []} onClose={() => setInstalling(null)} onDone={() => { setInstalling(null); installed.reload(true); list.reload(true); toast.success('Feature installed'); }} />}
      </Modal>

      <Modal open={!!cfgInst} onClose={() => setCfgInst(null)} title={`Configure ${cfgInst?.feature?.name ?? ''}`}>
        {cfgInst?.feature && <FeatureConfigEditor kind={cfgInst.feature.kind} value={cfgInst.config} submitLabel="Save settings" onCancel={() => setCfgInst(null)} onSubmit={async (config) => { await api(`/installed/${cfgInst.id}`, { method: 'PATCH', body: { config } }); toast.success('Settings saved'); setCfgInst(null); installed.reload(true); }} />}
      </Modal>

      <Modal open={creating} onClose={() => setCreating(false)} title="Create feature" wide>
        {creating && <CreateFeature meta={meta.data} onClose={() => setCreating(false)} onDone={() => { setCreating(false); mine.reload(true); setTab('mine'); toast.success('Submitted for review'); }} />}
      </Modal>
    </>
  );
}

function InstallFlow({ feature, bots, existing, onClose, onDone }: { feature: Feature; bots: Bot[]; existing: Installed[]; onClose: () => void; onDone: () => void }) {
  const [botId, setBotId] = useState('');
  const bot = bots.find((b) => b.id === botId);
  const already = existing.some((i) => i.botId === botId && i.featureId === feature.id);
  if (!bots.length) return <Empty icon="bot" title="Create a bot first" text="Features are installed onto a bot." action={<Link to="/app/bots?new=1" className="btn btn-primary">Create bot</Link>} />;
  return (
    <div className="space-y-4">
      <Field label="Install on"><select className="input" value={botId} onChange={(e) => setBotId(e.target.value)}><option value="">Select a bot…</option>{bots.map((b) => <option key={b.id} value={b.id}>{b.name} (v{b.version})</option>)}</select></Field>
      {bot && !compatible(feature, bot) && <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">This feature lists compatibility with {compatText(feature)}; this bot uses {bot.version}.</p>}
      {already && <p className="text-sm text-amber-300">Already installed on this bot.</p>}
      {botId && !already && <FeatureConfigEditor kind={feature.kind} value={feature.defaultConfig} submitLabel="Install" onCancel={onClose} onSubmit={async (config) => { await api('/installed', { method: 'POST', body: { botId, featureId: feature.id, config } }); onDone(); }} />}
    </div>
  );
}

function CreateFeature({ meta, onClose, onDone }: { meta: Meta | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: '', description: '', category: '', kind: 'chat-responder', version: '1.0.0' });
  const [step, setStep] = useState<'info' | 'config'>('info');
  const [err, setErr] = useState('');
  if (!meta) return <Skeleton className="h-40" />;
  const next = () => { if (f.name.trim().length < 2 || f.description.trim().length < 10 || !f.category) return setErr('Fill in a name, a description (10+ characters) and a category.'); setErr(''); setStep('config'); };
  if (step === 'config') return <FeatureConfigEditor kind={f.kind} value={defaultConfigFor(f.kind)} submitLabel="Submit for review" onCancel={() => setStep('info')} onSubmit={async (defaultConfig) => { await api('/features', { method: 'POST', body: { ...f, defaultConfig, compatibility: { mcVersions: 'all' } } }); onDone(); }} />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-400">Custom features are declarative: you pick a safe built-in behavior and configure it. No code is executed.</p>
      {err && <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{err}</div>}
      <Field label="Name"><input className="input" maxLength={48} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Description"><textarea className="input min-h-24" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Select…</option>{meta.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></Field>
        <Field label="Type" hint={meta.kinds.find((k) => k.kind === f.kind)?.description}><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{meta.kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></Field>
      </div>
      <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={next}>Next: configure</Button></div>
    </div>
  );
}

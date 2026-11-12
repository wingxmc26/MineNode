import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Mail, Megaphone, UserPlus, Wrench } from 'lucide-react';
import { Switch } from '../ui/Switch.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import type { AdminSettings } from '../../types.js';

const BLANK: AdminSettings = {
  defaultBotLimit: 3, defaultFeatureLimit: 5, maxTotalBots: 200, allowPublicSubmissions: true, allowRegistrations: true,
  announcementEnabled: false, announcementLevel: 'info', announcementMessage: '', maintenanceMode: false, maintenanceMessage: '',
  supportEmail: 'wingxmc26@gmail.com',
};

const LEVEL_STYLE = {
  info: { box: 'border-info/25 bg-info/10', icon: <Info className="h-4 w-4 text-info" /> },
  warning: { box: 'border-warn/30 bg-warn/10', icon: <AlertTriangle className="h-4 w-4 text-warn" /> },
  success: { box: 'border-go/30 bg-go/10', icon: <CheckCircle2 className="h-4 w-4 text-go" /> },
} as const;

function Block({ icon, title, hint, children }: { icon: React.ReactNode; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="mt-0.5 text-ink-3">{icon}</span>
        <div>
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {hint && <p className="mt-0.5 text-[13px] text-ink-3">{hint}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/** Quotas, access rules, the site-wide announcement, maintenance mode and the support address. */
export function PlatformSettings() {
  const { authFetch } = useAuth();
  const toast = useToast();
  const [saved, setSaved] = useState<AdminSettings | null>(null);
  const [form, setForm] = useState<AdminSettings>(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await authFetch('/api/admin/settings');
        if (!res.ok) throw new Error();
        const { settings } = await res.json();
        const merged = { ...BLANK, ...settings } as AdminSettings;
        if (live) { setSaved(merged); setForm(merged); }
      } catch {
        if (live) setLoadFailed(true);
      }
    })();
    return () => { live = false; };
  }, [authFetch]);

  const set = <K extends keyof AdminSettings>(key: K, value: AdminSettings[K]) => { setForm((f) => ({ ...f, [key]: value })); setError(null); };
  const dirty = !!saved && JSON.stringify(saved) !== JSON.stringify(form);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          defaultBotLimit: Number(form.defaultBotLimit),
          defaultFeatureLimit: Number(form.defaultFeatureLimit),
          maxTotalBots: Number(form.maxTotalBots),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'The settings could not be saved.'); return; }
      const merged = { ...BLANK, ...data.settings } as AdminSettings;
      setSaved(merged);
      setForm(merged);
      toast.success('Platform settings saved', form.maintenanceMode ? 'Maintenance mode is on.' : undefined);
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed) return <div className="panel px-6 py-10 text-center text-sm text-ink-3">The settings could not be loaded. Refresh the page and try again.</div>;
  if (!saved) return <div className="panel h-40 animate-working" aria-busy="true" />;

  const level = LEVEL_STYLE[form.announcementLevel] ?? LEVEL_STYLE.info;

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl space-y-5 pb-24">
      <Block icon={<Megaphone className="h-4 w-4" />} title="Announcement banner" hint="Shown at the top of every page for signed-in users. People can dismiss it for their session.">
        <Switch checked={form.announcementEnabled} onChange={(v) => set('announcementEnabled', v)} label="Show the announcement" />
        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <label className="field">
            <span className="field-label">Style</span>
            <select className="select" value={form.announcementLevel} onChange={(e) => set('announcementLevel', e.target.value as AdminSettings['announcementLevel'])}>
              <option value="info">Information</option>
              <option value="warning">Warning</option>
              <option value="success">Good news</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Message</span>
            <textarea className="textarea" rows={2} maxLength={280} value={form.announcementMessage} onChange={(e) => set('announcementMessage', e.target.value)} placeholder="Scheduled maintenance on Friday 02:00 UTC. Bots keep running." />
            <span className="field-hint text-right tabular-nums">{form.announcementMessage.length} / 280</span>
          </label>
        </div>
        {form.announcementMessage && (
          <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm text-ink ${level.box}`} aria-label="Preview">
            <span className="mt-0.5">{level.icon}</span>
            <span>{form.announcementMessage}</span>
          </div>
        )}
      </Block>

      <Block icon={<Wrench className="h-4 w-4" />} title="Maintenance mode" hint="Bots that are already running keep running. Starting and restarting bots is paused, and everyone sees a notice.">
        <Switch checked={form.maintenanceMode} onChange={(v) => set('maintenanceMode', v)} label="Pause starting bots" />
        <label className="field">
          <span className="field-label">Message shown to users</span>
          <textarea className="textarea" rows={2} maxLength={280} value={form.maintenanceMessage} onChange={(e) => set('maintenanceMessage', e.target.value)} placeholder="We are upgrading the servers. Starting bots is paused for a short while." />
          <span className="field-hint text-right tabular-nums">{form.maintenanceMessage.length} / 280</span>
        </label>
      </Block>

      <Block icon={<UserPlus className="h-4 w-4" />} title="Limits and access" hint="New accounts get the default limits. Change one user's limits under Users.">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="field">
            <span className="field-label">Default bot limit</span>
            <input className="input tabular-nums" type="number" min={1} max={999} value={form.defaultBotLimit} onChange={(e) => set('defaultBotLimit', e.target.valueAsNumber as number)} />
          </label>
          <label className="field">
            <span className="field-label">Default feature uploads</span>
            <input className="input tabular-nums" type="number" min={1} max={999} value={form.defaultFeatureLimit} onChange={(e) => set('defaultFeatureLimit', e.target.valueAsNumber as number)} />
          </label>
          <label className="field">
            <span className="field-label">Bots running platform-wide</span>
            <input className="input tabular-nums" type="number" min={1} max={100000} value={form.maxTotalBots} onChange={(e) => set('maxTotalBots', e.target.valueAsNumber as number)} />
          </label>
        </div>
        <Switch checked={form.allowRegistrations} onChange={(v) => set('allowRegistrations', v)} label="Allow new registrations" description="Turn this off to close sign-up while keeping existing accounts working." />
        <Switch checked={form.allowPublicSubmissions} onChange={(v) => set('allowPublicSubmissions', v)} label="Allow public feature submissions" description="Users can send features for review before they appear in the public directory." />
      </Block>

      <Block icon={<Mail className="h-4 w-4" />} title="Support contact" hint="Shown to users in the support window and used for the “Prefer email?” link.">
        <label className="field max-w-md">
          <span className="field-label">Support email</span>
          <input className="input" type="email" value={form.supportEmail} onChange={(e) => set('supportEmail', e.target.value)} placeholder="wingxmc26@gmail.com" autoComplete="off" />
        </label>
      </Block>

      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-edge bg-surface/95 px-4 py-3 backdrop-blur-md lg:bottom-0 lg:left-[248px]">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-3">
          {error && <p role="alert" className="mr-auto text-[13px] text-stop">{error}</p>}
          {!error && dirty && <span className="mr-auto text-[13px] text-warn">Unsaved changes</span>}
          {dirty && <button type="button" className="btn btn-ghost" onClick={() => { setForm(saved); setError(null); }} disabled={saving}>Discard</button>}
          <button type="submit" className="btn btn-primary" disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save settings'}</button>
        </div>
      </div>
    </form>
  );
}

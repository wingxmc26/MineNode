import React, { useEffect, useMemo, useState } from 'react';
import { BotProfile, CustomFeature } from '../types.js';

interface Props {
  feature: CustomFeature;
  profile: BotProfile;
  onSave: (activeFeatures: string[], featureConfigs: Record<string, Record<string, any>>) => Promise<void>;
}

type Field = { type: 'string' | 'number' | 'boolean'; label?: string; default?: any; description?: string; secret?: boolean };

/** One feature on a bot: on/off toggle plus an auto-generated settings form from the feature's configSchema. */
export function BotFeatureCard({ feature, profile, onSave }: Props) {
  const schema = useMemo<Record<string, Field>>(() => {
    try { return feature.configSchema ? JSON.parse(feature.configSchema) : {}; } catch { return {}; }
  }, [feature.configSchema]);
  const keys = Object.keys(schema);
  const isEnabled = !!profile.activeFeatures?.includes(feature.id);
  const saved = profile.featureConfigs?.[feature.id] || {};
  const savedSecrets = profile.featureSecretKeys?.[feature.id] || [];

  const initial = () => {
    const d: Record<string, any> = {};
    for (const k of keys) d[k] = schema[k].secret ? '' : saved[k] ?? schema[k].default ?? (schema[k].type === 'boolean' ? false : '');
    return d;
  };
  const [draft, setDraft] = useState<Record<string, any>>(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { setDraft(initial()); setNote(null); /* eslint-disable-next-line */ }, [profile.id, feature.id, feature.configSchema]);

  const run = async (nextActive: string[]) => {
    setBusy(true);
    setNote(null);
    try {
      const configs = { ...(profile.featureConfigs || {}), [feature.id]: { ...draft } };
      await onSave(nextActive, configs);
      setNote({ ok: true, text: 'Saved' + (profile.status === 'running' ? ' and applied to the running bot.' : '.') });
    } catch (e: any) {
      setNote({ ok: false, text: e?.message || 'Failed to save' });
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    const cur = profile.activeFeatures || [];
    void run(isEnabled ? cur.filter(id => id !== feature.id) : [...cur, feature.id]);
  };

  return (
    <div className="bg-[#121417] border border-neutral-800 rounded-xl p-4 flex flex-col justify-between gap-3">
      <div>
        <div className="flex items-start justify-between gap-2 mb-2">
          <h4 className="text-sm font-semibold text-white">{feature.name}</h4>
          <span className="text-[10px] text-neutral-500 font-mono">v{feature.version}</span>
        </div>
        <p className="text-xs text-neutral-400 mb-3 line-clamp-3">{feature.description}</p>
        <div className="flex flex-wrap gap-1">
          {feature.permissions.map(p => (
            <span key={p} className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-400">{p}</span>
          ))}
        </div>
      </div>

      {keys.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-neutral-800/80">
          {keys.map(k => {
            const f = schema[k];
            const label = f.label || k;
            return (
              <label key={k} className="block text-[11px] text-neutral-400">
                <span className="block mb-1">{label}{f.secret && savedSecrets.includes(k) ? ' (saved – leave blank to keep)' : ''}</span>
                {f.type === 'boolean' ? (
                  <input type="checkbox" checked={!!draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.checked })} />
                ) : (
                  <input
                    type={f.secret ? 'password' : f.type === 'number' ? 'number' : 'text'}
                    value={draft[k] ?? ''}
                    autoComplete="off"
                    onChange={e => setDraft({ ...draft, [k]: f.type === 'number' ? e.target.value : e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-neutral-900 border border-neutral-800 rounded-lg text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                )}
                {f.description && <span className="block mt-0.5 text-[10px] text-neutral-600">{f.description}</span>}
              </label>
            );
          })}
          <button
            disabled={busy || !isEnabled}
            onClick={() => run(profile.activeFeatures || [])}
            className="px-3 py-1 text-xs rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            Save settings
          </button>
        </div>
      )}

      <div className="pt-3 border-t border-neutral-800/80 flex items-center justify-between gap-2">
        <span className={`text-[11px] ${note ? (note.ok ? 'text-emerald-400' : 'text-red-400') : 'text-neutral-500'}`}>{note?.text || 'Status'}</span>
        <button
          disabled={busy}
          onClick={toggle}
          className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
            isEnabled
              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
              : 'bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-white'
          }`}
        >
          {isEnabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>
    </div>
  );
}

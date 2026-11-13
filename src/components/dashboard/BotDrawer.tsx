import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { ConfirmDialog, Drawer } from '../ui/Dialog.js';
import { PixelAvatar } from '../ui/PixelAvatar.js';
import { useBot } from '../../context/BotContext.js';
import { useToast } from '../../context/ToastContext.js';
import type { BotProfile } from '../../types.js';
import { BotForm } from './BotForm.js';
import { SchedulePanel } from './SchedulePanel.js';
import { AlertsPanel } from './AlertsPanel.js';
import { OverviewPanel } from './OverviewPanel.js';
import {
  draftFromProfile, draftToPayload, emptyDraft, sameDraft, validateDraft,
  type Draft, type DraftProblem, type DraftTab,
} from './draft.js';

export type DrawerTab = 'overview' | DraftTab;
export interface DrawerTarget { id: string | null; tab?: DrawerTab }

interface Props {
  target: DrawerTarget;
  onClose: () => void;
  /** Called after a bot was created so the page can point the drawer at it. */
  onCreated: (id: string) => void;
  /** Called after a delete or duplicate so the page can follow. */
  onDuplicated: (id: string) => void;
  setCurrentTab: (tab: string) => void;
}

const TAB_LABEL: Record<DrawerTab, string> = { overview: 'Overview', settings: 'Settings', schedule: 'Schedule', alerts: 'Alerts' };

/** One panel for everything about a bot: how it is doing, how it is set up, when it runs and who gets told. */
export function BotDrawer({ target, onClose, onCreated, onDuplicated, setCurrentTab }: Props) {
  const {
    profiles, activeStates, fleetStats, createProfile, updateProfile, deleteProfile, duplicateProfile,
    startBot, stopBot, restartBot, setSelectedProfileId,
  } = useBot();
  const toast = useToast();

  const profile = useMemo(() => (target.id ? profiles.find((p) => p.id === target.id) ?? null : null), [profiles, target.id]);
  const isNew = target.id === null;

  const [tab, setTab] = useState<DrawerTab>(target.tab ?? (isNew ? 'settings' : 'overview'));
  const [draft, setDraft] = useState<Draft>(() => (profile ? draftFromProfile(profile) : emptyDraft()));
  const baseline = useRef<Draft>(draft);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const overlayOpen = useRef(false);
  overlayOpen.current = confirmDiscard || confirmDelete;

  const dirty = !sameDraft(draft, baseline.current);
  const patch = useCallback((p: Partial<Draft>) => { setDraft((d) => ({ ...d, ...p })); setProblem(null); }, []);

  // The bot can disappear while the drawer is open (deleted in another tab).
  useEffect(() => { if (!isNew && !profile) onClose(); }, [isNew, profile, onClose]);

  const requestClose = useCallback(() => {
    if (overlayOpen.current) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }, [dirty, onClose]);

  // Closing the tab or reloading with edits in the form asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const live = profile ? activeStates[profile.id] : undefined;
  const stats = profile ? fleetStats[profile.id] : undefined;
  const tabs: DrawerTab[] = isNew ? ['settings', 'schedule', 'alerts'] : ['overview', 'settings', 'schedule', 'alerts'];

  const save = async () => {
    const found = validateDraft(draft, !!profile?.hasDiscordWebhook);
    if (found) {
      setProblem(found);
      setTab(found.tab);
      if (found.field) setTimeout(() => document.getElementById(`field-${found.field}`)?.focus(), 30);
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      const body = draftToPayload(draft, profile ?? undefined);
      if (profile) {
        const r = await updateProfile({ ...profile, ...body } as BotProfile);
        const next = { ...draft, loginPassword: '', discordWebhookUrl: '' };
        baseline.current = next;
        setDraft(next);
        const active = !!live && ['online', 'connecting', 'reconnecting'].includes(live.status);
        if (r.restartRequired && active) {
          toast.toast({ title: 'Saved', description: 'Restart the bot to apply the connection changes.', tone: 'info', action: { label: 'Restart now', onClick: () => { void restartBot(profile); } } });
        } else {
          toast.success('Changes saved', r.restartRequired ? 'They apply the next time the bot starts.' : undefined);
        }
      } else {
        const id = await createProfile(body as Omit<BotProfile, 'id' | 'userId'>);
        baseline.current = draft;
        toast.success(`${draft.name.trim()} is ready`, 'Start it from the overview.');
        onCreated(id);
      }
    } catch (e: any) {
      setProblem({ tab: tab === 'overview' ? 'settings' : tab, message: e?.message || 'The bot could not be saved. Try again.' });
    } finally {
      setSaving(false);
    }
  };

  const run = async (fn: () => Promise<{ success: boolean; message: string }>, ok: string) => {
    setActing(true);
    const r = await fn();
    setActing(false);
    if (r.success) toast.success(ok);
    else toast.error('That did not work', r.message);
  };

  const doDuplicate = async () => {
    if (!profile) return;
    setActing(true);
    try {
      const id = await duplicateProfile(profile.id);
      toast.success('Bot duplicated', 'The copy is stopped. Change what you need and start it.');
      onDuplicated(id);
    } catch (e: any) {
      toast.error('Could not duplicate the bot', e?.message);
    } finally {
      setActing(false);
    }
  };

  const doDelete = async () => {
    if (!profile) return;
    setDeleting(true);
    try {
      await deleteProfile(profile.id);
      toast.success(`${profile.name} deleted`);
      baseline.current = draft;
      setConfirmDelete(false);
      onClose();
    } catch (e: any) {
      toast.error('Could not delete the bot', e?.message);
      setDeleting(false);
    }
  };

  const showFooter = tab !== 'overview';
  const address = profile ? `${profile.serverHost}:${profile.serverPort || 25565}` : undefined;

  const footer = showFooter ? (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1 text-[13px]" aria-live="polite">
        {problem ? (
          <span role="alert" className="text-stop">{problem.message}</span>
        ) : dirty ? (
          <span className="text-warn">You have unsaved changes.</span>
        ) : (
          <span className="text-ink-3">{isNew ? 'Fill in the server and save.' : 'All changes saved.'}</span>
        )}
      </div>
      <button type="button" className="btn btn-ghost" onClick={requestClose} disabled={saving}>{dirty ? 'Discard' : 'Close'}</button>
      <button type="button" className="btn btn-primary" onClick={save} disabled={saving || (!isNew && !dirty)}>
        {saving ? 'Saving…' : isNew ? 'Create bot' : 'Save changes'}
      </button>
    </div>
  ) : profile ? (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4 text-stop" /> <span className="text-stop">Delete</span></button>
      <button type="button" className="btn btn-secondary ml-auto" onClick={doDuplicate} disabled={acting}><Copy className="h-4 w-4" /> Duplicate</button>
    </div>
  ) : null;

  return (
    <>
      <Drawer
        open
        onClose={requestClose}
        width={620}
        title={isNew ? 'New bot' : profile?.name ?? ''}
        subtitle={isNew ? 'Connect a bot to a Minecraft Java server.' : <span className="font-mono">{address}</span>}
        lead={!isNew && profile ? <PixelAvatar name={profile.botUsername} size={36} /> : undefined}
        footer={footer}
      >
        <div role="tablist" aria-label="Bot sections" className="sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-edge bg-surface px-3 pt-2">
          {tabs.map((t) => {
            const active = tab === t;
            const on = (t === 'schedule' && draft.schedule.enabled) || (t === 'alerts' && draft.notifications.discordEnabled);
            return (
              <button
                key={t}
                role="tab"
                id={`tab-${t}`}
                aria-selected={active}
                aria-controls={`panel-${t}`}
                type="button"
                onClick={() => setTab(t)}
                className={`relative -mb-px flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold transition-colors ${active ? 'border-go text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
              >
                {TAB_LABEL[t]}
                {on && <span aria-label="on" className="h-1.5 w-1.5 rounded-full bg-go" />}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'overview' && profile && (
            <OverviewPanel
              profile={profile}
              live={live}
              stats={stats}
              busy={acting}
              onStart={() => run(() => startBot(profile), `Starting ${profile.name}`)}
              onStop={() => run(() => stopBot(profile.id), `${profile.name} stopped`)}
              onRestart={() => run(() => restartBot(profile), `Restarting ${profile.name}`)}
              onConsole={() => { setSelectedProfileId(profile.id); setCurrentTab('control-panel'); }}
              onGoto={(t) => setTab(t)}
            />
          )}
          {tab === 'settings' && (
            <BotForm draft={draft} onChange={patch} hasSavedPassword={!!profile?.hasLoginPassword} invalidField={problem?.tab === 'settings' ? problem.field : undefined} />
          )}
          {tab === 'schedule' && <SchedulePanel schedule={draft.schedule} onChange={(schedule) => patch({ schedule })} />}
          {tab === 'alerts' && (
            <AlertsPanel
              profileId={profile?.id}
              notifications={draft.notifications}
              webhookUrl={draft.discordWebhookUrl}
              hasSavedWebhook={!!profile?.hasDiscordWebhook}
              onChange={patch}
              invalid={problem?.field === 'webhook'}
            />
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard your changes?"
        body="The changes you made to this bot have not been saved."
        confirmLabel="Discard changes"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => { setConfirmDiscard(false); baseline.current = draft; onClose(); }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${profile?.name ?? 'this bot'}?`}
        body={
          <>
            {live && ['online', 'connecting', 'reconnecting'].includes(live.status) ? 'The bot is running and will be stopped. ' : ''}
            Its settings, schedule, saved password, webhook and availability history are removed. This cannot be undone.
          </>
        }
        confirmLabel="Delete bot"
        busy={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={doDelete}
      />
    </>
  );
}

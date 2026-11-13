import React, { useState } from 'react';
import { BellRing, Send, Trash2 } from 'lucide-react';
import { Switch } from '../ui/Switch.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import type { AlertEvent, NotificationSettings } from '../../types.js';

const EVENTS: Array<{ key: AlertEvent; label: string; hint: string }> = [
  { key: 'online', label: 'Bot joins the server', hint: 'Sent each time the bot gets in, including after a reconnect.' },
  { key: 'offline', label: 'Bot goes offline', hint: 'The connection ended and the bot is not coming back by itself.' },
  { key: 'kicked', label: 'Bot is kicked', hint: 'Includes the reason the server gave.' },
  { key: 'error', label: 'Connection error', hint: 'Wrong address, version mismatch or a failed login.' },
];

interface Props {
  profileId?: string;
  notifications: NotificationSettings;
  /** '' keeps the saved webhook, null removes it, anything else replaces it. */
  webhookUrl: string | null;
  hasSavedWebhook: boolean;
  onChange: (patch: { notifications?: NotificationSettings; discordWebhookUrl?: string | null }) => void;
  invalid?: boolean;
}

/** Discord alerts. The webhook is write-only: it is encrypted on the server and never sent back. */
export function AlertsPanel({ profileId, notifications, webhookUrl, hasSavedWebhook, onChange, invalid }: Props) {
  const { authFetch } = useAuth();
  const toast = useToast();
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  const typed = webhookUrl ?? '';
  const removing = webhookUrl === null;
  const hasHook = !removing && (hasSavedWebhook || typed.trim() !== '');

  const sendTest = async () => {
    setTesting(true);
    setTestError(null);
    try {
      const res = await authFetch('/api/alerts/test', {
        method: 'POST',
        body: JSON.stringify({ profileId, url: typed.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setTestError(data.error || 'The test message could not be sent.'); return; }
      toast.success('Test message sent', data.message || 'Check your Discord channel.');
    } catch {
      setTestError('Could not reach the server. Try again in a moment.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5 px-5 py-5">
      <Switch
        icon={<BellRing className="h-4 w-4" />}
        checked={notifications.discordEnabled}
        onChange={(v) => onChange({ notifications: { ...notifications, discordEnabled: v } })}
        label="Send alerts to Discord"
        description="Get a message in your own channel when something happens to this bot, even when you are not on the site."
      />

      {notifications.discordEnabled && (
        <>
          <div className="field">
            <label className="field-label" htmlFor="field-webhook">Webhook URL</label>
            <input
              id="field-webhook"
              className="input font-mono"
              type="url"
              value={typed}
              onChange={(e) => onChange({ discordWebhookUrl: e.target.value })}
              placeholder={removing ? 'Paste a new webhook URL' : hasSavedWebhook ? 'A webhook is saved. Paste a new one to replace it' : 'https://discord.com/api/webhooks/…'}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={invalid ? true : undefined}
              aria-describedby="webhook-hint"
            />
            <p id="webhook-hint" className="field-hint">
              In Discord: Channel settings, Integrations, Webhooks, New webhook, then copy the URL. It is stored encrypted and never shown again.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={sendTest} disabled={testing || !hasHook}>
                <Send className="h-4 w-4" /> {testing ? 'Sending…' : 'Send test message'}
              </button>
              {hasSavedWebhook && !removing && typed === '' && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ discordWebhookUrl: null })}>
                  <Trash2 className="h-4 w-4" /> Remove saved webhook
                </button>
              )}
              {removing && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ discordWebhookUrl: '' })}>
                  Keep saved webhook
                </button>
              )}
            </div>
            {testError && <p role="alert" className="mt-2 text-[13px] text-stop">{testError}</p>}
            {removing && <p className="mt-2 text-[13px] text-warn">The saved webhook is removed when you save.</p>}
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink">Tell me when</h3>
            <div className="space-y-4">
              {EVENTS.map((ev) => (
                <Switch
                  key={ev.key}
                  checked={notifications.events[ev.key]}
                  onChange={(v) => onChange({ notifications: { ...notifications, events: { ...notifications.events, [ev.key]: v } } })}
                  label={ev.label}
                  description={ev.hint}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

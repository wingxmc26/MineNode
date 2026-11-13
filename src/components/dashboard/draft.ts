import type { BotProfile, BotSchedule, NotificationSettings } from '../../types.js';
import { browserTimeZone } from '../../lib/format.js';
import { normalizeSchedule } from '../../lib/schedule.js';

export type HostType = 'custom' | 'railway' | 'render';

/** Everything the bot form can change, held as one value so "unsaved changes" is a simple comparison. */
export interface Draft {
  name: string;
  hostType: HostType;
  serverHost: string;
  serverPort: number;
  botUsername: string;
  authType: 'offline' | 'microsoft';
  version: string;
  autoReconnect: boolean;
  reconnectDelay: number;
  autoLogin: boolean;
  /** Write-only. Empty keeps the saved password. */
  loginPassword: string;
  loginCommand: string;
  autoEat: boolean;
  autoArmor: boolean;
  autoTotem: boolean;
  afkAntiKick: boolean;
  guardMode: boolean;
  autoFish: boolean;
  autoUpload: boolean;
  customCommandName: string;
  customCommandPattern: string;
  schedule: BotSchedule;
  notifications: NotificationSettings;
  /** Write-only. '' keeps the saved webhook, null removes it. */
  discordWebhookUrl: string | null;
}

export const VERSIONS = ['auto', '1.20.4', '1.20.2', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9'];

export const defaultSchedule = (): BotSchedule => ({ enabled: false, timezone: browserTimeZone(), windows: [] });
export const defaultNotifications = (): NotificationSettings => ({
  discordEnabled: false,
  events: { online: true, offline: true, kicked: true, error: true },
});

export function emptyDraft(): Draft {
  return {
    name: '',
    hostType: 'custom',
    serverHost: '',
    serverPort: 25565,
    botUsername: `Bot_${Math.floor(1000 + Math.random() * 9000)}`,
    authType: 'offline',
    version: 'auto',
    autoReconnect: true,
    reconnectDelay: 15,
    autoLogin: true,
    loginPassword: '',
    loginCommand: 'auto',
    autoEat: true,
    autoArmor: true,
    autoTotem: true,
    afkAntiKick: false,
    guardMode: false,
    autoFish: false,
    autoUpload: false,
    customCommandName: 'Edit',
    customCommandPattern: '/edit {player}',
    schedule: defaultSchedule(),
    notifications: defaultNotifications(),
    discordWebhookUrl: '',
  };
}

export function draftFromProfile(p: BotProfile): Draft {
  const base = emptyDraft();
  return {
    name: p.name,
    hostType: p.hostType || 'custom',
    serverHost: p.serverHost,
    serverPort: p.serverPort || 25565,
    botUsername: p.botUsername,
    authType: p.authType,
    version: p.version || 'auto',
    autoReconnect: p.autoReconnect,
    reconnectDelay: p.reconnectDelay || 15,
    autoLogin: p.autoLogin !== undefined ? p.autoLogin : true,
    loginPassword: '',
    loginCommand: p.loginCommand || 'auto',
    autoEat: p.autoEat !== undefined ? p.autoEat : true,
    autoArmor: p.autoArmor !== undefined ? p.autoArmor : true,
    autoTotem: p.autoTotem !== undefined ? p.autoTotem : true,
    afkAntiKick: Boolean(p.afkAntiKick),
    guardMode: Boolean(p.guardMode),
    autoFish: Boolean(p.autoFish),
    autoUpload: Boolean(p.autoUpload),
    customCommandName: p.customCommandName || 'Edit',
    customCommandPattern: p.customCommandPattern || '/edit {player}',
    schedule: p.schedule
      ? { enabled: !!p.schedule.enabled, timezone: p.schedule.timezone || base.schedule.timezone, windows: p.schedule.windows.map((w) => ({ ...w, days: [...w.days] })) }
      : base.schedule,
    notifications: p.notifications
      ? { discordEnabled: !!p.notifications.discordEnabled, events: { ...base.notifications.events, ...p.notifications.events } }
      : base.notifications,
    discordWebhookUrl: '',
  };
}

export type DraftTab = 'settings' | 'schedule' | 'alerts';
export interface DraftProblem { tab: DraftTab; field?: string; message: string }

/** Client-side checks that give a specific message before the request is sent. The server checks everything again. */
export function validateDraft(d: Draft, hasSavedWebhook: boolean): DraftProblem | null {
  if (!d.name.trim()) return { tab: 'settings', field: 'name', message: 'Give the bot a name so you can tell it apart.' };
  if (!d.serverHost.trim()) return { tab: 'settings', field: 'serverHost', message: 'Enter the server address, for example play.example.net.' };
  if (!d.botUsername.trim()) return { tab: 'settings', field: 'botUsername', message: 'Enter the in-game name the bot will join with.' };
  if (!Number.isInteger(d.serverPort) || d.serverPort < 1 || d.serverPort > 65535) {
    return { tab: 'settings', field: 'serverPort', message: 'The port must be a number between 1 and 65535. Minecraft uses 25565 by default.' };
  }
  const s = normalizeSchedule(d.schedule);
  if (s.ok === false) return { tab: 'schedule', message: s.error };
  if (d.notifications.discordEnabled) {
    const willHaveHook = d.discordWebhookUrl === null ? false : !!d.discordWebhookUrl.trim() || hasSavedWebhook;
    if (!willHaveHook) return { tab: 'alerts', field: 'webhook', message: 'Paste a Discord webhook URL to turn alerts on.' };
  }
  return null;
}

/** The body sent to the server. Secrets are only included when the person typed something. */
export function draftToPayload(d: Draft, existing?: BotProfile): Partial<BotProfile> & { loginPassword?: string } {
  const schedule = normalizeSchedule(d.schedule);
  return {
    name: d.name.trim(),
    serverHost: d.serverHost.trim().replace(/\s+/g, ''),
    serverPort: d.serverPort,
    botUsername: d.botUsername.trim(),
    authType: d.authType,
    version: d.version,
    autoReconnect: d.autoReconnect,
    reconnectDelay: Number.isFinite(d.reconnectDelay) ? Math.min(300, Math.max(5, Math.round(d.reconnectDelay))) : 15,
    autoLogin: d.autoLogin,
    loginPassword: d.loginPassword,
    loginCommand: d.loginCommand,
    autoEat: d.autoEat,
    autoArmor: d.autoArmor,
    autoTotem: d.autoTotem,
    afkAntiKick: d.afkAntiKick,
    guardMode: d.guardMode,
    autoFish: d.autoFish,
    autoUpload: d.autoUpload,
    hostType: d.hostType,
    customCommandName: d.customCommandName,
    customCommandPattern: d.customCommandPattern,
    schedule: schedule.ok ? schedule.value : d.schedule,
    notifications: d.notifications,
    discordWebhookUrl: d.discordWebhookUrl,
    activeFeatures: existing ? existing.activeFeatures : [],
  };
}

export const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

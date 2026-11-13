import { validateHostFormat, validatePort } from './netGuard.ts';
import { validateDiscordWebhookUrl, normalizeNotifications } from './notify.ts';
import { normalizeSchedule } from '../src/lib/schedule.ts';
import type { BotProfile, CustomFeature } from '../src/types.js';

/** Fields a client may set on a bot profile. Everything else is ignored. */
const STRING_FIELDS = ['name', 'serverHost', 'botUsername', 'version', 'loginCommand', 'customCommandName', 'customCommandPattern'] as const;
const BOOL_FIELDS = [
  'autoReconnect', 'autoLogin', 'autoEat', 'autoArmor', 'autoTotem', 'afkAntiKick', 'guardMode', 'autoFish', 'autoUpload',
  'humanizedPhysics', 'disableSprintOnServer', 'autoFixMovePackets', 'zeroGravitySpawnGuard', 'stealthNinjaMode',
] as const;
const NUMBER_FIELDS: Record<string, [number, number]> = {
  serverPort: [1, 65535],
  reconnectDelay: [5, 3600],
  packetJitterMs: [0, 1000],
  movementSpeedCap: [0.05, 1],
  kickCooldownSec: [5, 3600],
};

export interface SanitizedProfile {
  data: Partial<BotProfile>;
  /** undefined = untouched, string = set/replace, null = remove */
  loginPassword?: string | null;
  /** Same semantics as loginPassword: validated Discord webhook URL, null removes it. */
  discordWebhookUrl?: string | null;
  /** featureId -> key -> value (string = set, null = remove) for secret feature settings */
  featureSecrets?: Record<string, Record<string, string | null>>;
}

export function sanitizeProfileInput(
  input: any,
  opts: { partial: boolean; accessibleFeatures: CustomFeature[]; existing?: Partial<BotProfile> }
): { ok: true; value: SanitizedProfile } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Request body must be a JSON object.' };
  const out: Record<string, any> = {};

  for (const k of STRING_FIELDS) {
    if (input[k] === undefined) continue;
    if (typeof input[k] !== 'string') return { ok: false, error: `"${k}" must be a string.` };
    out[k] = input[k].trim();
  }
  for (const k of BOOL_FIELDS) {
    if (input[k] === undefined) continue;
    out[k] = !!input[k];
  }
  for (const [k, [min, max]] of Object.entries(NUMBER_FIELDS)) {
    if (input[k] === undefined) continue;
    const n = Number(input[k]);
    if (!Number.isFinite(n)) return { ok: false, error: `"${k}" must be a number.` };
    out[k] = Math.min(max, Math.max(min, n));
  }
  if (input.authType !== undefined) {
    if (input.authType !== 'offline' && input.authType !== 'microsoft') return { ok: false, error: 'authType must be "offline" or "microsoft".' };
    out.authType = input.authType;
  }
  if (input.hostType !== undefined) {
    if (!['custom', 'railway', 'render'].includes(input.hostType)) return { ok: false, error: 'Invalid hostType.' };
    out.hostType = input.hostType;
  }

  if (out.name !== undefined && (out.name.length < 1 || out.name.length > 64)) return { ok: false, error: 'Name must be 1-64 characters.' };
  if (out.serverHost !== undefined) {
    out.serverHost = out.serverHost.replace(/\s+/g, '');
    const err = validateHostFormat(out.serverHost);
    if (err) return { ok: false, error: err };
  }
  if (out.serverPort !== undefined) {
    const port = validatePort(Math.round(out.serverPort));
    if (!port) return { ok: false, error: 'Port must be between 1 and 65535.' };
    out.serverPort = port;
  }
  const authType = out.authType ?? opts.existing?.authType ?? 'offline';
  if (out.botUsername !== undefined) {
    const re = authType === 'microsoft' ? /^[A-Za-z0-9_.@+-]{1,64}$/ : /^[A-Za-z0-9_]{1,16}$/;
    if (!re.test(out.botUsername)) {
      return { ok: false, error: authType === 'microsoft' ? 'Invalid Microsoft account name.' : 'Bot username must be 1-16 letters, digits or underscores.' };
    }
  }
  if (out.version !== undefined && !/^(auto|\d{1,2}(\.\d{1,2}){1,2})?$/.test(out.version)) return { ok: false, error: 'Invalid Minecraft version.' };
  if (out.loginCommand !== undefined && out.loginCommand.length > 120) return { ok: false, error: 'Login command is too long.' };
  for (const k of ['customCommandName', 'customCommandPattern'] as const) {
    if (out[k] !== undefined && out[k].length > 120) return { ok: false, error: `"${k}" is too long.` };
  }

  let loginPassword: string | null | undefined;
  if (input.loginPassword !== undefined) {
    if (input.loginPassword === null) loginPassword = null;
    else if (typeof input.loginPassword !== 'string' || input.loginPassword.length > 128) return { ok: false, error: 'Invalid login password.' };
    else if (input.loginPassword.trim() !== '') loginPassword = input.loginPassword.trim(); // '' = keep existing
  }

  if (input.schedule !== undefined) {
    const r = normalizeSchedule(input.schedule);
    if (!r.ok) return { ok: false, error: r.error };
    out.schedule = r.value;
  }

  if (input.notifications !== undefined) {
    const r = normalizeNotifications(input.notifications);
    if (!r.ok) return { ok: false, error: r.error };
    out.notifications = r.value;
  }

  let discordWebhookUrl: string | null | undefined;
  if (input.discordWebhookUrl !== undefined) {
    if (input.discordWebhookUrl === null) discordWebhookUrl = null;
    else if (typeof input.discordWebhookUrl === 'string' && input.discordWebhookUrl.trim() === '') discordWebhookUrl = undefined; // '' = keep existing
    else {
      const r = validateDiscordWebhookUrl(input.discordWebhookUrl);
      if (!r.ok) return { ok: false, error: r.error };
      discordWebhookUrl = r.url;
    }
  }

  let featureSecrets: SanitizedProfile['featureSecrets'];
  if (input.activeFeatures !== undefined) {
    if (!Array.isArray(input.activeFeatures) || input.activeFeatures.length > 20 || input.activeFeatures.some((x: any) => typeof x !== 'string')) {
      return { ok: false, error: 'activeFeatures must be an array of up to 20 feature ids.' };
    }
    const ids = Array.from(new Set<string>(input.activeFeatures));
    const allowed = new Set(opts.accessibleFeatures.map((f) => f.id));
    const bad = ids.find((id) => !allowed.has(id));
    if (bad) return { ok: false, error: `Feature "${bad}" does not exist or is not available to you.` };
    out.activeFeatures = ids;
  }

  if (input.featureConfigs !== undefined) {
    if (!input.featureConfigs || typeof input.featureConfigs !== 'object' || Array.isArray(input.featureConfigs)) return { ok: false, error: 'featureConfigs must be an object.' };
    const configs: Record<string, Record<string, any>> = {};
    featureSecrets = {};
    for (const [fid, cfg] of Object.entries<any>(input.featureConfigs)) {
      const feat = opts.accessibleFeatures.find((f) => f.id === fid);
      if (!feat || !cfg || typeof cfg !== 'object') continue;
      let schema: Record<string, { type: string; secret?: boolean }> = {};
      try { schema = feat.configSchema ? JSON.parse(feat.configSchema) : {}; } catch { schema = {}; }
      const clean: Record<string, any> = {};
      for (const [key, val] of Object.entries<any>(cfg)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(key)) continue;
        const def = schema[key];
        if (Object.keys(schema).length > 0 && !def) continue; // not declared by the feature
        const type = def?.type || typeof val;
        let v: any = val;
        if (type === 'number') { v = Number(val); if (!Number.isFinite(v)) continue; }
        else if (type === 'boolean') v = !!val;
        else if (type === 'string') { if (val === null && def?.secret) v = null; else v = String(val ?? '').slice(0, 500); }
        else continue;
        if (def?.secret) {
          (featureSecrets[fid] ||= {})[key] = v === '' ? undefined as any : v; // '' keeps existing secret
          if (v === '') delete featureSecrets[fid][key];
        } else {
          clean[key] = v;
        }
      }
      configs[fid] = clean;
    }
    out.featureConfigs = configs;
  }

  if (!opts.partial) {
    for (const k of ['name', 'serverHost', 'botUsername'] as const) {
      if (!out[k]) return { ok: false, error: `"${k}" is required.` };
    }
    out.serverPort ??= 25565;
    out.authType ??= 'offline';
    out.autoReconnect ??= true;
    out.reconnectDelay ??= 15;
    out.activeFeatures ??= [];
  }

  return { ok: true, value: { data: out as Partial<BotProfile>, loginPassword, discordWebhookUrl, featureSecrets } };
}

/** Platform-wide settings (persisted to Firestore `systemSettings/global` by server.ts). */
export const globalSettings = {
  defaultBotLimit: Number(process.env.DEFAULT_BOT_LIMIT) || 3,
  defaultFeatureLimit: Number(process.env.DEFAULT_FEATURE_LIMIT) || 5,
  allowPublicSubmissions: true,
  allowRegistrations: true,
  maxTotalBots: Number(process.env.MAX_TOTAL_BOTS) || 200,
  /** Banner shown to every signed-in user (set by an administrator). */
  announcementEnabled: false,
  announcementLevel: 'info' as 'info' | 'warning' | 'success',
  announcementMessage: '',
  /** While on, only administrators can start or restart bots. Bots that are already running are left alone. */
  maintenanceMode: false,
  maintenanceMessage: 'MineNode is in maintenance. Bots that are already running are not affected.',
  /** Shown to users who need help. Defaults to the primary administrator. */
  supportEmail: (process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL || 'wingxmc26@gmail.com').trim(),
};
export type GlobalSettings = typeof globalSettings;

export const ANNOUNCEMENT_LEVELS = ['info', 'warning', 'success'] as const;
const EMAIL_RE = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[A-Za-z]{2,}$/;

/** Single-line text without control characters, trimmed and capped. */
export function cleanLine(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

const int = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;

/**
 * Validates an admin "update settings" request. Unknown keys are ignored; invalid values for known keys are
 * rejected so the admin gets a clear error instead of a silently ignored change.
 */
export function sanitizeSettingsPatch(
  body: any,
  current: GlobalSettings = globalSettings
): { ok: true; patch: Partial<GlobalSettings> } | { ok: false; error: string } {
  const b = body && typeof body === 'object' ? body : {};
  const patch: Partial<GlobalSettings> = {};

  for (const [key, min, max] of [
    ['defaultBotLimit', 1, 999],
    ['defaultFeatureLimit', 1, 999],
    ['maxTotalBots', 1, 100000],
  ] as const) {
    if (b[key] === undefined) continue;
    const v = int(b[key], min, max);
    if (v === undefined) return { ok: false, error: `"${key}" must be a whole number between ${min} and ${max}.` };
    patch[key] = v;
  }
  for (const key of ['allowPublicSubmissions', 'allowRegistrations', 'announcementEnabled', 'maintenanceMode'] as const) {
    if (b[key] === undefined) continue;
    if (typeof b[key] !== 'boolean') return { ok: false, error: `"${key}" must be true or false.` };
    patch[key] = b[key];
  }
  if (b.announcementLevel !== undefined) {
    if (!(ANNOUNCEMENT_LEVELS as readonly string[]).includes(b.announcementLevel)) {
      return { ok: false, error: 'Announcement level must be info, warning or success.' };
    }
    patch.announcementLevel = b.announcementLevel;
  }
  for (const [key, max] of [['announcementMessage', 280], ['maintenanceMessage', 280]] as const) {
    if (b[key] === undefined) continue;
    const v = cleanLine(b[key], max);
    if (v === undefined) return { ok: false, error: `"${key}" must be text.` };
    patch[key] = v;
  }
  if (b.supportEmail !== undefined) {
    const v = cleanLine(b.supportEmail, 254);
    if (!v || !EMAIL_RE.test(v)) return { ok: false, error: 'Support email is not a valid address.' };
    patch.supportEmail = v;
  }

  const merged = { ...current, ...patch };
  if (merged.announcementEnabled && !merged.announcementMessage) {
    return { ok: false, error: 'Write the announcement text before turning the banner on.' };
  }
  if (merged.maintenanceMode && !merged.maintenanceMessage) {
    return { ok: false, error: 'Write a maintenance message before turning maintenance mode on.' };
  }
  return { ok: true, patch };
}

/** What signed-out and signed-in clients may know. Never include anything sensitive here. */
export function publicSettingsView(s: GlobalSettings = globalSettings) {
  return {
    allowRegistrations: s.allowRegistrations,
    allowPublicSubmissions: s.allowPublicSubmissions,
    supportEmail: s.supportEmail,
    announcement: s.announcementEnabled && s.announcementMessage ? { level: s.announcementLevel, message: s.announcementMessage } : null,
    maintenance: { enabled: s.maintenanceMode, message: s.maintenanceMessage },
  };
}

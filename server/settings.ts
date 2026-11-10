/** Platform-wide settings (persisted to Firestore `systemSettings/global` by server.ts). */
export const globalSettings = {
  defaultBotLimit: Number(process.env.DEFAULT_BOT_LIMIT) || 3,
  defaultFeatureLimit: Number(process.env.DEFAULT_FEATURE_LIMIT) || 5,
  allowPublicSubmissions: true,
  allowRegistrations: true,
  maxTotalBots: Number(process.env.MAX_TOTAL_BOTS) || 200,
};
export type GlobalSettings = typeof globalSettings;

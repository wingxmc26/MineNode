export type AuthType = 'offline' | 'microsoft';

/** One weekly run window. `days` use 0 = Sunday ... 6 = Saturday. Times are 24h "HH:MM" in the schedule's time zone. */
export interface ScheduleWindow {
  days: number[];
  start: string;
  end: string;
}

export interface BotSchedule {
  enabled: boolean;
  /** IANA zone such as "Asia/Dhaka". */
  timezone: string;
  windows: ScheduleWindow[];
}

export type AlertEvent = 'online' | 'offline' | 'kicked' | 'error';

export interface NotificationSettings {
  discordEnabled: boolean;
  events: Record<AlertEvent, boolean>;
}

export interface BotProfile {
  id: string;
  userId: string;
  name: string;
  serverHost: string;
  serverPort: number;
  botUsername: string;
  authType: AuthType;
  version?: string;
  autoReconnect: boolean;
  reconnectDelay: number;
  autoLogin?: boolean;
  /** Write-only: sent to the server when saving, never returned (stored encrypted server-side). */
  loginPassword?: string;
  hasLoginPassword?: boolean;
  loginCommand?: string;
  // Automation & Anti-Kick physics settings
  autoEat?: boolean;
  autoArmor?: boolean;
  autoTotem?: boolean;
  afkAntiKick?: boolean;
  guardMode?: boolean;
  autoFish?: boolean;
  autoUpload?: boolean;
  hostType?: 'custom' | 'railway' | 'render';
  // Anti-Cheat & Rate Limit tuning
  packetJitterMs?: number;
  movementSpeedCap?: number;
  humanizedPhysics?: boolean;
  disableSprintOnServer?: boolean;
  kickCooldownSec?: number;
  autoFixMovePackets?: boolean;
  zeroGravitySpawnGuard?: boolean;
  stealthNinjaMode?: boolean;
  activeFeatures: string[];
  featureConfigs?: Record<string, Record<string, any>>;
  /** featureId -> names of secret config fields that currently have a stored value. */
  featureSecretKeys?: Record<string, string[]>;
  status?: 'stopped' | 'running';
  lastHeartbeat?: string;
  customCommandName?: string;
  customCommandPattern?: string;
  /** Run the bot only inside these weekly windows. */
  schedule?: BotSchedule;
  notifications?: NotificationSettings;
  /** Write-only: encrypted server-side. Send a URL to set it, null to remove it, '' to keep the current one. */
  discordWebhookUrl?: string | null;
  hasDiscordWebhook?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type BotConnectionStatus =
  | 'stopped'
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'error'
  | 'kicked';

export interface KickTelemetryInfo {
  isKicked: boolean;
  reason: string;
  cooldownSec: number;
  kickTime: number;
  nextAllowedTime: number;
}

export interface BotLiveState {
  profileId: string;
  status: BotConnectionStatus;
  uptime: number; // in seconds
  ping: number;
  health: number;
  maxHealth: number;
  food: number;
  coordinates: { x: number; y: number; z: number } | null;
  dimension: string | null;
  errorMessage?: string;
  msaCode?: { userCode: string; verificationUri: string; expiresAt: number } | null;
  lastConnected?: string;
  kickInfo?: KickTelemetryInfo | null;
  gracePeriodActive?: boolean;
  graceRemainingMs?: number;
  packetSyncStatus?: {
    lastSyncTime: string;
    terrainLoaded: boolean;
    packetErrorCount: number;
    zeroGravityActive: boolean;
  };
  physicsTelemetry?: {
    velocity: number;
    packetRate: number;
    antiCheatRisk: 'Low' | 'Medium' | 'High';
  };
  activeAutomations?: {
    autoEat?: boolean;
    autoArmor?: boolean;
    autoTotem?: boolean;
    afkAntiKick?: boolean;
    guardMode?: boolean;
    autoFish?: boolean;
    humanizedPhysics?: boolean;
  };
  serverInfo?: {
    host: string;
    port: number;
    version?: string;
  };
}

export interface ConsoleLogMessage {
  id: string;
  profileId: string;
  type: 'info' | 'chat' | 'warn' | 'error' | 'system';
  message: string;
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  profileId: string;
  sender: string;
  message: string;
  isBot: boolean;
  timestamp: string;
}

export interface PlayerInfo {
  username: string;
  displayName?: string;
  ping?: number;
  uuid?: string;
  /** Only present when the player is inside the bot's render distance. */
  position?: { x: number; y: number; z: number };
  distance?: number;
}

export interface ItemEnchantment {
  name: string;
  level: number;
  displayName: string;
  shortName?: string;
}

export interface InventoryItem {
  slot: number;
  name: string;
  displayName: string;
  count: number;
  stackSize?: number;
  durabilityUsed?: number;
  maxDurability?: number;
  enchants?: ItemEnchantment[];
  category?: 'weapons' | 'armor' | 'food' | 'blocks' | 'tools' | 'other';
}

export interface FeatureManifest {
  name: string;
  description: string;
  version: string;
  entryPoint: string;
  botApiVersion: string;
  permissions: Array<'chat' | 'movement' | 'events' | 'status'>;
  configSchema?: Record<string, {
    type: 'string' | 'number' | 'boolean';
    label: string;
    default?: any;
    description?: string;
    /** Secret values are stored encrypted server-side and never sent back to the browser. */
    secret?: boolean;
  }>;
}

export interface CustomFeature {
  id: string;
  userId: string;
  authorEmail: string;
  name: string;
  description: string;
  version: string;
  entryPoint: string;
  botApiVersion: string;
  permissions: string[];
  configSchema?: string; // serialized JSON
  code: string;
  storagePath?: string;
  downloadUrl?: string;
  isPublic: boolean;
  status: 'private' | 'pending' | 'approved' | 'rejected' | 'suspended';
  createdAt: string;
  updatedAt: string;
  activeCount?: number;
}

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  botLimit: number;
  featureLimit: number;
  isSuspended: boolean;
  activeBotsCount?: number;
  emailVerified?: boolean;
  createdAt?: string;
}

/** Row in the admin user-management table. */
export interface ManagedUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  botLimit: number;
  featureLimit: number;
  isSuspended: boolean;
  suspendReason?: string;
  isPrimaryAdmin: boolean;
  activeBotsCount: number;
  botProfilesCount: number;
  featuresCount: number;
  createdAt?: string;
  lastLoginAt?: string;
  lastSignInAuth?: string;
  emailVerified?: boolean;
  disabled?: boolean;
  providers?: string[];
}

export interface ManagedUserDetail extends ManagedUser {
  bots: Array<{ id: string; name: string; serverHost: string; serverPort: number; status: string }>;
  features: Array<{ id: string; name: string; version: string; status: string }>;
  recentActivity: ActivityLog[];
}

export interface ActivityLog {
  id: string;
  userId: string;
  userEmail: string;
  action: string;
  category: 'user' | 'admin' | 'bot' | 'feature' | 'security';
  details: string;
  timestamp: string;
  /** Set for events that belong to one bot, so the UI can link to it. */
  profileId?: string;
  /** Severity used by the activity feed (defaults to "info"). */
  level?: 'info' | 'success' | 'warning' | 'error';
}

/** Per-bot availability numbers shown on the dashboard. */
export interface BotStatsSummary {
  profileId: string;
  sessions: number;
  kicks: number;
  errors: number;
  reconnects: number;
  totalUptimeSec: number;
  lastOnlineAt?: string;
  lastOfflineAt?: string;
  /** 48 cells for the last 24 hours, oldest first. 0..1 = share of that 30-minute slot spent online, null = no data. */
  ribbon: Array<number | null>;
  /** Share of the observed time (up to 24h) the bot was online. null while there is no data yet. */
  availability24h: number | null;
  /** Last 7 rolling days, oldest first, same meaning as ribbon cells. */
  daily: Array<number | null>;
}

export type AnnouncementLevel = 'info' | 'warning' | 'success';

export interface PublicSettings {
  allowRegistrations: boolean;
  allowPublicSubmissions: boolean;
  supportEmail: string;
  announcement: { level: AnnouncementLevel; message: string } | null;
  maintenance: { enabled: boolean; message: string };
}

/** Everything an administrator can change at runtime. */
export interface AdminSettings {
  defaultBotLimit: number;
  defaultFeatureLimit: number;
  maxTotalBots: number;
  allowPublicSubmissions: boolean;
  allowRegistrations: boolean;
  announcementEnabled: boolean;
  announcementLevel: AnnouncementLevel;
  announcementMessage: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  supportEmail: string;
}

export type SupportRequestType = 'bot_limit' | 'feature_limit' | 'general';
export type SupportRequestStatus = 'open' | 'approved' | 'rejected';

export interface SupportRequest {
  id: string;
  userId: string;
  userEmail: string;
  displayName?: string;
  type: SupportRequestType;
  /** For limit requests: the limit the user asks for. */
  requestedValue?: number;
  /** The user's limit at the time of the request. */
  currentValue?: number;
  message: string;
  status: SupportRequestStatus;
  adminNote?: string;
  /** For approved limit requests: the limit that was actually granted. */
  grantedValue?: number;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface WorkerMetrics {
  cpuUsagePercent: number;
  ramUsageMb: number;
  totalRamMb: number;
  activeBots: number;
  workerUptime: number;
  status: 'healthy' | 'degraded' | 'critical';
  nodeVersion: string;
  platform: string;
}

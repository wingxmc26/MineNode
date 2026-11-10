export type AuthType = 'offline' | 'microsoft';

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

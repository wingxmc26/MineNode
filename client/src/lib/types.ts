export type BotStatus = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'error';

export interface Limits { maxBots: number; maxRunningBots: number; maxInstalledFeatures: number; maxCustomFeatures: number }

export interface Profile {
  user: { uid: string; email: string; displayName: string; role: 'user' | 'support' | 'admin' | 'superadmin'; plan: string; planName: string; status: string; settings: { emailNotifications: boolean }; createdAt: number };
  permissions: string[];
  limits: Limits;
  maintenance: { message: string } | null;
}

export interface ReconnectCfg { enabled: boolean; delaySec: number; maxDelaySec: number; maxAttempts: number; backoff: boolean; kickCooldownSec: number }
export interface AutomationCfg {
  autoEat: { enabled: boolean; hungerThreshold: number };
  autoArmor: { enabled: boolean };
  autoTotem: { enabled: boolean };
  antiAfk: { enabled: boolean; minIntervalSec: number; maxIntervalSec: number };
  guardMode: { enabled: boolean; range: number };
  autoFish: { enabled: boolean };
  authMe: { enabled: boolean };
  humanize: { enabled: boolean; lookSteps: number; jitterPct: number };
  respawnGraceSec: number;
  uploadLogs: boolean;
}

export interface Bot {
  id: string; name: string; host: string; port: number; version: string; username: string;
  reconnect: ReconnectCfg; automation: AutomationCfg; hasAuthmePassword: boolean;
  status: BotStatus; lastError: { message: string; code?: string; at: number } | null; nextReconnectAt: number | null;
  createdAt: number; updatedAt: number; lastOnlineAt: number | null; lastLogUpload: { path: string; at: number } | null; desiredRunning: boolean;
}

export interface Telemetry {
  botId: string; status: BotStatus; uptimeSec: number; ping: number | null; health: number | null; food: number | null; saturation: number | null;
  oxygen: number | null; level: number | null; position: { x: number; y: number; z: number } | null; yaw: number | null; pitch: number | null;
  onGround: boolean | null; dimension: string | null; gameMode: string | null;
  players: { username: string; ping: number | null; gamemode: number | null; position: { x: number; y: number; z: number } | null }[];
  inventory: { name: string; displayName: string; count: number; slot: number }[];
  equipment: { hand: string | null; offhand: string | null; head: string | null; chest: string | null; legs: string | null; feet: string | null };
  server: { host: string; port: number; version: string | null; difficulty: string | null; maxPlayers: number | null; onlinePlayers: number | null; serverBrand: string | null };
  monitoring: {
    positionCorrectionsLastMin: number; positionCorrectionsTotal: number; packetsPerSec: number; graceRemainingSec: number; kicks: number;
    lastKick: { reason: string; at: number } | null;
    antiCheatRisk: { level: 'low' | 'elevated' | 'high'; factors: string[]; basis: string };
  };
  diagnostics: { lastConnectMs: number | null; lastPingMs: number | null; resolvedVersion: string | null; attempts: number; nextReconnectAt: number | null; lastError: { message: string; at: number } | null };
  automation: { eating: boolean; fishing: boolean; catches: number; attacks: number; armorEquips: number; totemEquips: number; meals: number; afkActions: number };
  reconnectHistory: { at: number; attempt: number; reason: string; delaySec: number }[];
}

export interface LogLine { t: number; level: 'info' | 'warn' | 'error' | 'debug'; msg: string }
export interface ChatLine { t: number; kind: 'chat' | 'system' | 'self'; text: string }

export interface Feature {
  id: string; name: string; description: string; category: string; kind: string; version: string; defaultConfig: any;
  compatibility: { mcVersions: 'all' | string[] }; status: 'pending' | 'approved' | 'rejected'; visibility: 'public' | 'hidden';
  featured: boolean; builtIn: boolean; authorId: string; authorName: string; installCount: number; reviewNote: string | null; createdAt: number; updatedAt: number;
}
export interface Installed { id: string; botId: string; featureId: string; enabled: boolean; config: any; installedAt: number; updatedAt: number; feature: Feature | null }

export interface Plan { id: string; name: string; description: string; priceMonthly: number | null; limits: Limits; features: string[]; highlighted: boolean; visible: boolean }

export const DEFAULT_AUTOMATION: AutomationCfg = {
  autoEat: { enabled: false, hungerThreshold: 14 },
  autoArmor: { enabled: false },
  autoTotem: { enabled: false },
  antiAfk: { enabled: false, minIntervalSec: 20, maxIntervalSec: 60 },
  guardMode: { enabled: false, range: 4 },
  autoFish: { enabled: false },
  authMe: { enabled: false },
  humanize: { enabled: true, lookSteps: 6, jitterPct: 20 },
  respawnGraceSec: 5,
  uploadLogs: false,
};
export const DEFAULT_RECONNECT: ReconnectCfg = { enabled: true, delaySec: 15, maxDelaySec: 300, maxAttempts: 0, backoff: true, kickCooldownSec: 30 };

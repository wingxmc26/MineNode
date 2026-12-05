export type Edition = "java" | "bedrock";
export type AuthMode = "offline" | "microsoft";
export type BotStatus = "offline" | "connecting" | "online" | "reconnecting" | "error";
export interface AfkSettings {
  walking: boolean; jumping: boolean; sneaking: boolean; looking: boolean;
  blockBreaking: boolean; blockName: string; intervalSeconds: number;
}
export interface BotConfig {
  id: string; name: string; edition: Edition; host: string; port: number;
  username: string; version?: string; auth: AuthMode;
  afk: AfkSettings; autoReconnect: boolean; reconnectDelaySeconds: number;
  createdAt: number;
}
export interface BotSnapshot extends BotConfig {
  status: BotStatus; uptimeSeconds: number; lastError?: string;
}
export interface LogEntry { id: string; botId: string; at: number; level: "info"|"warn"|"error"|"chat"; message: string; }

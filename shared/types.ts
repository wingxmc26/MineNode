export type Edition='java'|'bedrock';export type Auth='offline'|'microsoft';
export type State='offline'|'connecting'|'online'|'reconnecting'|'crashed';
export interface BotConfig{id:string;name:string;edition:Edition;host:string;port:number;username:string;version:string;auth:Auth;
 afk:{walk:boolean;jump:boolean;sneak:boolean;look:boolean;dig:boolean;minMs:number;maxMs:number};
 reconnect:{enabled:boolean;delayMs:number;max:number}}
export interface LogEntry{t:number;type:'system'|'chat'|'error'|'command';msg:string}
export interface BotView extends BotConfig{state:State;uptimeMs:number;tries:number;unsupported:string[]}

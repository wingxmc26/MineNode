import { Worker } from 'node:worker_threads';
import { TokenBucket } from './rateLimit.ts';
import type { CustomFeature } from '../src/types.js';

export interface SandboxedFeatureInstance {
  featureId: string;
  name: string;
  version: string;
  active: boolean;
  logs: Array<{ type: 'log' | 'warn' | 'error'; message: string; timestamp: string }>;
  error?: string;
}

interface Running {
  instance: SandboxedFeatureInstance;
  worker: Worker;
  cleanups: Array<() => void>;
  statusTimer: NodeJS.Timeout;
  watchdog: NodeJS.Timeout;
  lastAlive: number;
}

const WORKER_URL = new URL('./featureWorker.mjs', import.meta.url);
const WATCHDOG_MS = 6000;

const CHAT_EVENTS = new Set(['chat', 'servermsg']);
const SAFE_EVENTS = new Set(['spawn', 'death', 'rain', 'time', 'kicked', 'playerJoined', 'playerLeft', 'health']);
const CONTROLS = new Set(['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak']);

/**
 * Hosts custom features, one isolated worker thread per feature.
 * Permissions are enforced here (host side) as well as by the API surface the
 * worker builds, so a compromised worker still cannot exceed its manifest.
 */
export class FeatureRuntime {
  private running = new Map<string, Running>();

  constructor(
    private bot: any,
    private onLog: (log: { featureId: string; type: string; message: string }) => void
  ) {}

  public loadFeature(feature: CustomFeature, userConfig: Record<string, any> = {}): boolean {
    this.unloadFeature(feature.id);
    const permissions = Array.isArray(feature.permissions) ? feature.permissions : [];
    const bot = this.bot;

    const instance: SandboxedFeatureInstance = {
      featureId: feature.id, name: feature.name, version: feature.version, active: true, logs: [],
    };
    const log = (type: 'log' | 'warn' | 'error', message: string) => {
      instance.logs.push({ type, message: String(message).slice(0, 500), timestamp: new Date().toISOString() });
      if (instance.logs.length > 100) instance.logs.shift();
      this.onLog({ featureId: feature.id, type, message: String(message).slice(0, 500) });
    };

    let worker: Worker;
    try {
      worker = new Worker(WORKER_URL, {
        workerData: { code: feature.code, config: userConfig, permissions, botUsername: bot?.username || '' },
        env: {},
        argv: [],
        execArgv: [],
        stdout: false,
        stderr: false,
        resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 16, stackSizeMb: 2, codeRangeSizeMb: 16 },
      });
    } catch (e: any) {
      log('error', `Could not start feature worker: ${e.message}`);
      return false;
    }

    const cleanups: Array<() => void> = [];
    const chatBucket = new TokenBucket(3, 0.8);
    let droppedWarn = 0;
    const subscribed = new Set<string>();

    const snapshotStatus = () => ({
      health: typeof bot?.health === 'number' ? bot.health : 20,
      food: typeof bot?.food === 'number' ? bot.food : 20,
      dimension: bot?.game?.dimension || 'unknown',
      position: bot?.entity?.position
        ? { x: Math.round(bot.entity.position.x), y: Math.round(bot.entity.position.y), z: Math.round(bot.entity.position.z) }
        : null,
    });

    const forward = (event: string, args: any[]) => {
      try { worker.postMessage({ type: 'event', event, args }); } catch { /* worker gone */ }
    };

    const subscribe = (event: string) => {
      if (subscribed.has(event) || !bot) return;
      if (CHAT_EVENTS.has(event)) {
        if (!permissions.includes('chat')) return log('warn', `Event "${event}" denied: missing "chat" permission.`);
      } else if (SAFE_EVENTS.has(event)) {
        if (!permissions.includes('events')) return log('warn', `Event "${event}" denied: missing "events" permission.`);
      } else {
        return log('warn', `Subscription to event "${event}" denied by security policy.`);
      }
      subscribed.add(event);

      let handler: (...a: any[]) => void;
      let busEvent = event;
      switch (event) {
        case 'chat':
          handler = (u: string, m: string) => { if (u !== bot.username) forward('chat', [String(u), String(m)]); };
          break;
        case 'servermsg':
          busEvent = 'messagestr';
          handler = (m: string) => forward('servermsg', [String(m).slice(0, 1000)]);
          break;
        case 'kicked':
          handler = (r: any) => forward('kicked', [typeof r === 'string' ? r : JSON.stringify(r)]);
          break;
        case 'playerJoined':
        case 'playerLeft':
          handler = (p: any) => forward(event, [{ username: String(p?.username || '') }]);
          break;
        case 'time': {
          let last = 0;
          handler = () => { const n = Date.now(); if (n - last > 1000) { last = n; forward('time', [Number(bot.time?.timeOfDay) || 0]); } };
          break;
        }
        case 'health':
          handler = () => forward('health', [Number(bot.health) || 0, Number(bot.food) || 0]);
          break;
        default:
          handler = () => forward(event, []);
      }
      bot.on(busEvent, handler);
      cleanups.push(() => bot.removeListener(busEvent, handler));
    };

    const running: Running = {
      instance, worker, cleanups,
      statusTimer: setInterval(() => {
        if (permissions.includes('status')) {
          try { worker.postMessage({ type: 'status', status: snapshotStatus() }); } catch { /* ignore */ }
        }
      }, 2000),
      watchdog: setInterval(() => {
        if (Date.now() - running.lastAlive > WATCHDOG_MS) {
          log('error', 'Feature stopped responding and was terminated by the watchdog.');
          instance.error = 'watchdog timeout';
          this.unloadFeature(feature.id);
        }
      }, 2000),
      lastAlive: Date.now(),
    };

    worker.on('message', (msg: any) => {
      if (!msg || typeof msg !== 'object') return;
      switch (msg.type) {
        case 'alive': running.lastAlive = Date.now(); break;
        case 'ready':
          running.lastAlive = Date.now();
          log('log', `Feature "${feature.name}" v${feature.version} loaded and activated.`);
          if (permissions.includes('status')) worker.postMessage({ type: 'status', status: snapshotStatus() });
          break;
        case 'fatal':
          instance.error = String(msg.message);
          log('error', `Fatal compile/execution error: ${msg.message}`);
          this.unloadFeature(feature.id);
          break;
        case 'log':
          log(msg.level === 'warn' || msg.level === 'error' ? msg.level : 'log', String(msg.message));
          break;
        case 'subscribe': subscribe(String(msg.event)); break;
        case 'chat':
          if (!permissions.includes('chat') || typeof bot?.chat !== 'function') break;
          if (!chatBucket.take()) {
            if (droppedWarn++ % 20 === 0) log('warn', 'Chat rate limit hit (max ~1 message/sec); message dropped.');
            break;
          }
          try { bot.chat(String(msg.message).slice(0, 256)); } catch { /* ignore */ }
          break;
        case 'move':
          if (!permissions.includes('movement') || !bot) break;
          try {
            if (msg.op === 'control' && CONTROLS.has(msg.control)) bot.setControlState(msg.control, !!msg.state);
            else if (msg.op === 'look') bot.look(Number(msg.yaw) || 0, Number(msg.pitch) || 0, true);
            else if (msg.op === 'stop') bot.clearControlStates();
          } catch { /* ignore */ }
          break;
      }
    });
    worker.on('error', (err: any) => {
      instance.error = err?.message || String(err);
      log('error', `Feature crashed: ${instance.error}`);
      this.unloadFeature(feature.id);
    });
    worker.on('exit', () => {
      if (this.running.get(feature.id) === running) this.unloadFeature(feature.id);
    });

    this.running.set(feature.id, running);
    return true;
  }

  public unloadFeature(featureId: string) {
    const r = this.running.get(featureId);
    if (!r) return;
    this.running.delete(featureId);
    clearInterval(r.statusTimer);
    clearInterval(r.watchdog);
    for (const c of r.cleanups) { try { c(); } catch { /* ignore */ } }
    r.instance.active = false;
    try { r.worker.postMessage({ type: 'stop' }); } catch { /* ignore */ }
    r.worker.terminate().catch(() => {});
  }

  public unloadAll() {
    for (const id of Array.from(this.running.keys())) this.unloadFeature(id);
  }

  public isLoaded(featureId: string) {
    return this.running.has(featureId);
  }

  public getLoadedInstances(): SandboxedFeatureInstance[] {
    return Array.from(this.running.values()).map((r) => r.instance);
  }
}

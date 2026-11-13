// Feature worker: runs ONE untrusted feature inside its own worker thread + vm context.
//
// Isolation model (defence in depth):
//   1. A dedicated worker thread with an empty env and hard memory limits. A runaway feature can be
//      terminated by the parent without touching the main server process.
//   2. The vm context is created from a null-prototype object with code generation disabled
//      (no eval / new Function / WebAssembly), so the classic `x.constructor.constructor(...)` escape
//      has nothing to grab.
//   3. NO host object ever crosses into the context. The only bridge is one function that accepts and
//      returns plain strings, and it is captured inside a closure that user code cannot reach.
//   4. Every callback into user code runs under a vm timeout, so infinite loops are interrupted.
import { parentPort, workerData } from 'node:worker_threads';
import vm from 'node:vm';

const CALLBACK_TIMEOUT_MS = 1000;
const INIT_TIMEOUT_MS = 2000;
const MAX_TIMERS = 50;
const MAX_STRIKES = 3;

const post = (m) => parentPort.postMessage(m);
const state = { status: 'null', timers: new Map(), nextTimer: 1, strikes: 0, subs: new Map() };

// ---- Host side of the string-only bridge --------------------------------------------------------
function host(op, a, b, c) {
  op = String(op);
  switch (op) {
    case 'log':
      post({ type: 'log', level: a === 'warn' || a === 'error' ? a : 'log', message: String(b).slice(0, 500) });
      return undefined;
    case 'config':
      return JSON.stringify(workerData.config || {});
    case 'perms':
      return JSON.stringify(workerData.permissions || []);
    case 'status':
      return state.status;
    case 'chat.send':
      post({ type: 'chat', message: String(a).slice(0, 256) });
      return undefined;
    case 'movement.setControl':
      post({ type: 'move', op: 'control', control: String(a), state: b === 'true' });
      return undefined;
    case 'movement.look':
      post({ type: 'move', op: 'look', yaw: Number(a) || 0, pitch: Number(b) || 0 });
      return undefined;
    case 'movement.stop':
      post({ type: 'move', op: 'stop' });
      return undefined;
    case 'sub': {
      const ev = String(a);
      let ids = state.subs.get(ev);
      if (!ids) {
        ids = [];
        state.subs.set(ev, ids);
        post({ type: 'subscribe', event: ev });
      }
      if (ids.length < 20) ids.push(String(b));
      return undefined;
    }
    case 'timer': {
      if (state.timers.size >= MAX_TIMERS) {
        post({ type: 'log', level: 'warn', message: 'Timer limit reached (' + MAX_TIMERS + ').' });
        return '0';
      }
      const repeat = a === 'interval';
      const ms = Math.max(repeat ? 500 : 10, Math.min(60000, Number(b) || 100));
      const cbId = String(c);
      const handle = state.nextTimer++;
      const fire = () => {
        if (!repeat) state.timers.delete(handle);
        dispatch(cbId, '[]');
      };
      state.timers.set(handle, repeat ? setInterval(fire, ms) : setTimeout(fire, ms));
      return String(handle);
    }
    case 'clear': {
      const t = state.timers.get(Number(a));
      if (t) {
        clearTimeout(t);
        clearInterval(t);
        state.timers.delete(Number(a));
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

// ---- Context bootstrap: builds `api` etc. from inside the sandbox realm ------------------------
const BOOTSTRAP = `
(function () {
  'use strict';
  var h = __h;
  delete globalThis.__h;
  var cbs = new Map();
  var nextId = 1;
  function reg(fn) { var id = nextId++; cbs.set(id, fn); return id; }
  function logger(t) { return function (m) { h('log', t, String(m)); }; }
  var perms = JSON.parse(h('perms'));
  var api = { config: JSON.parse(h('config')), log: logger('log'), warn: logger('warn'), error: logger('error') };

  if (perms.indexOf('chat') !== -1) {
    api.chat = {
      send: function (m) { h('chat.send', String(m)); },
      onMessage: function (cb) { if (typeof cb === 'function') h('sub', 'chat', String(reg(cb))); },
      onServerMessage: function (cb) { if (typeof cb === 'function') h('sub', 'servermsg', String(reg(cb))); }
    };
  }
  if (perms.indexOf('movement') !== -1) {
    api.movement = {
      setControl: function (c, s) { h('movement.setControl', String(c), String(!!s)); },
      look: function (y, p) { h('movement.look', String(Number(y) || 0), String(Number(p) || 0)); },
      stop: function () { h('movement.stop'); }
    };
  }
  if (perms.indexOf('status') !== -1) {
    api.status = { get: function () { return JSON.parse(h('status')); } };
  }
  if (perms.indexOf('events') !== -1) {
    api.events = { on: function (ev, cb) { if (typeof cb === 'function') h('sub', String(ev), String(reg(cb))); } };
  }

  function timer(kind) {
    return function (fn, ms) {
      if (typeof fn !== 'function') return 0;
      var id = reg(kind === 'once' ? function () { cbs.delete(id); fn(); } : fn);
      return Number(h('timer', kind, String(ms), String(id)));
    };
  }
  function clearT(handle) { h('clear', String(handle)); }

  function freeze(o) { if (o && typeof o === 'object') { Object.keys(o).forEach(function (k) { freeze(o[k]); }); Object.freeze(o); } return o; }
  var out = {
    api: freeze(api),
    console: Object.freeze({ log: api.log, warn: api.warn, error: api.error }),
    setTimeout: timer('once'), setInterval: timer('interval'), clearTimeout: clearT, clearInterval: clearT
  };
  Object.keys(out).forEach(function (k) {
    Object.defineProperty(globalThis, k, { value: out[k], writable: false, configurable: false });
  });

  Object.defineProperty(globalThis, '__dispatch', {
    value: function (id, argsJson) {
      var f = cbs.get(Number(id));
      if (!f) return;
      var args = JSON.parse(argsJson);
      try { f.apply(undefined, args); }
      catch (e) { h('log', 'error', 'Callback error: ' + (e && e.message ? e.message : String(e))); }
    },
    writable: false, configurable: false, enumerable: false
  });
})();
`;

const ctx = vm.createContext(Object.create(null), {
  codeGeneration: { strings: false, wasm: false },
  microtaskMode: 'afterEvaluate', // promise jobs run inside the timeout-guarded call too
});
ctx.__h = host;
vm.runInContext(BOOTSTRAP, ctx, { filename: 'bootstrap.js' });

const dispatchScript = new vm.Script('__dispatch(__a, __b)', { filename: 'dispatch.js' });

function dispatch(id, argsJson) {
  try {
    ctx.__a = String(id);
    ctx.__b = String(argsJson);
    dispatchScript.runInContext(ctx, { timeout: CALLBACK_TIMEOUT_MS });
  } catch (err) {
    const msg = err && err.message ? String(err.message) : String(err);
    post({ type: 'log', level: 'error', message: 'Callback aborted: ' + msg });
    if (/timed out/i.test(msg) && ++state.strikes >= MAX_STRIKES) {
      post({ type: 'fatal', message: 'Feature disabled: callbacks exceeded the time limit ' + MAX_STRIKES + ' times.' });
    }
  }
}

parentPort.on('message', (m) => {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'event') {
    const ids = state.subs.get(String(m.event)) || [];
    let args = '[]';
    try { args = JSON.stringify(Array.isArray(m.args) ? m.args : []); } catch (e) {}
    for (const id of ids) dispatch(id, args);
  } else if (m.type === 'status') {
    try { state.status = JSON.stringify(m.status ?? null); } catch (e) { state.status = 'null'; }
  } else if (m.type === 'stop') {
    for (const t of state.timers.values()) { clearTimeout(t); clearInterval(t); }
    state.timers.clear();
    clearInterval(heartbeat);
    process.exit(0);
  }
});

// Liveness ping consumed by the parent's watchdog.
const heartbeat = setInterval(() => post({ type: 'alive' }), 1000);

// ---- Run the feature's entry point --------------------------------------------------------------
try {
  const script = new vm.Script(
    '(function () { "use strict"; try {\n' +
      String(workerData.code) +
      '\n} catch (err) { api.error("Initialization failure: " + (err && err.message ? err.message : String(err))); } })();',
    { filename: 'feature.js' }
  );
  script.runInContext(ctx, { timeout: INIT_TIMEOUT_MS });
  post({ type: 'ready' });
} catch (err) {
  post({ type: 'fatal', message: (err && err.message ? err.message : String(err)) });
}

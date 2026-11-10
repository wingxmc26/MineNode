import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { FeatureRuntime } from '../featureRuntime.ts';

function makeBot() {
  const bot: any = new EventEmitter();
  bot.username = 'TestBot';
  bot.health = 0; // dead bot: must report 0, not 20
  bot.food = 7;
  bot.chatLog = [] as string[];
  bot.chat = (m: string) => bot.chatLog.push(m);
  bot.setControlState = () => {};
  bot.clearControlStates = () => {};
  bot.look = () => {};
  return bot;
}
const feat = (code: string, permissions: string[] = ['chat', 'events', 'status']): any => ({
  id: 'f1', name: 't', version: '1', code, permissions,
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(code: string, permissions?: string[], config = {}) {
  const bot = makeBot();
  const logs: string[] = [];
  const rt = new FeatureRuntime(bot, (l) => logs.push(`${l.type}:${l.message}`));
  rt.loadFeature(feat(code, permissions), config);
  return { bot, logs, rt };
}

test('feature can chat and receives events', async () => {
  const { bot, rt } = setup(`
    api.events.on('playerJoined', function (p) { api.chat.send('hi ' + p.username + ' ' + api.config.x); });
  `, ['chat', 'events'], { x: 42 });
  await wait(400);
  bot.emit('playerJoined', { username: 'Steve' });
  await wait(300);
  assert.deepEqual(bot.chatLog, ['hi Steve 42']);
  rt.unloadAll();
});

test('classic constructor-chain escapes cannot reach host process', async () => {
  const attempts = [
    `api.log(typeof api.log.constructor.constructor('return process')().env)`,
    `api.log(String(this.constructor.constructor('return process')()))`,
    `api.log(typeof (function(){}).constructor('return process')())`,
    `api.log(typeof Object.getPrototypeOf(api).constructor.constructor('return process')())`,
    `api.log(typeof eval('process'))`,
  ];
  for (const code of attempts) {
    const { logs, rt } = setup(code);
    await wait(500);
    const joined = logs.join('\n');
    assert.ok(!/object|ENV|\[object process\]/i.test(joined.replace(/Feature "t"/g, '')) || /error/i.test(joined),
      `escape attempt leaked: ${code}\n${joined}`);
    assert.ok(!logs.some((l) => /^log:(object|undefined)$/.test(l) && l.includes('object')), `leaked: ${code} -> ${joined}`);
    rt.unloadAll();
  }
});

test('infinite loop in a timer callback does not block the host', async () => {
  const { logs, rt } = setup(`setTimeout(function () { while (true) {} }, 20); api.log('armed');`);
  const start = Date.now();
  let ticks = 0;
  const iv = setInterval(() => ticks++, 50);
  await wait(1800);
  clearInterval(iv);
  assert.ok(ticks >= 20, `host event loop was starved (ticks=${ticks})`);
  assert.ok(logs.some((l) => /aborted|timeout|Script execution timed out/i.test(l)), logs.join('|'));
  assert.ok(Date.now() - start < 4000);
  rt.unloadAll();
});

test('promise microtask loops are interrupted too', async () => {
  const { logs, rt } = setup(`Promise.resolve().then(function () { while (true) {} }); api.log('x');`);
  let ticks = 0;
  const iv = setInterval(() => ticks++, 50);
  await wait(1500);
  clearInterval(iv);
  assert.ok(ticks >= 15, `starved ticks=${ticks}`);
  rt.unloadAll();
});

test('permissions are enforced: no chat api without permission', async () => {
  const { logs, rt } = setup(`api.log(typeof api.chat + ',' + typeof api.movement + ',' + typeof api.status)`, ['events']);
  await wait(400);
  assert.ok(logs.includes('log:undefined,undefined,undefined'), logs.join('|'));
  rt.unloadAll();
});

test('status snapshot reports real zero health (not a fake 20)', async () => {
  const { logs, rt } = setup(`
    setTimeout(function () { var s = api.status.get(); api.log('hp=' + s.health + ' food=' + s.food); }, 300);
  `);
  await wait(900);
  assert.ok(logs.includes('log:hp=0 food=7'), logs.join('|'));
  rt.unloadAll();
});

test('chat is rate limited', async () => {
  const { bot, rt } = setup(`for (var i = 0; i < 20; i++) api.chat.send('m' + i);`);
  await wait(600);
  assert.ok(bot.chatLog.length <= 4, `sent ${bot.chatLog.length}`);
  rt.unloadAll();
});

test('unloading removes bot listeners', async () => {
  const { bot, rt } = setup(`api.chat.onMessage(function(){});`);
  await wait(400);
  assert.equal(bot.listenerCount('chat'), 1);
  rt.unloadAll();
  assert.equal(bot.listenerCount('chat'), 0);
});

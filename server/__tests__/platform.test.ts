import test from 'node:test';
import assert from 'node:assert/strict';
import { isInWindow, nextTransition, normalizeSchedule, formatDays, describeWindow } from '../../src/lib/schedule.ts';
import { BotScheduler, type ScheduledProfile } from '../scheduler.ts';
import {
  validateDiscordWebhookUrl, normalizeNotifications, shouldNotify, buildDiscordPayload, NotifyThrottle, sendDiscord,
} from '../notify.ts';
import {
  emptyStats, openSession, closeSession, closeStaleSessions, buildRibbon, summarize, StatsStore, HOUR, DAY,
  type BotStats, type StatsPersistence,
} from '../stats.ts';
import { validateSupportInput, validateResolution } from '../support.ts';
import { sanitizeSettingsPatch, publicSettingsView, globalSettings } from '../settings.ts';
import { sanitizeProfileInput } from '../profiles.ts';
import type { BotSchedule, SupportRequest } from '../../src/types.ts';

const at = (iso: string) => new Date(iso);
const weekdays: BotSchedule = { enabled: true, timezone: 'UTC', windows: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }] };

// ---------------------------------------------------------------------------------------------
// schedule
// ---------------------------------------------------------------------------------------------
test('weekly window: inside, outside, end is exclusive, wrong day', () => {
  const dhaka: BotSchedule = { enabled: true, timezone: 'Asia/Dhaka', windows: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }] };
  assert.equal(isInWindow(dhaka, at('2026-11-09T04:00:00Z')), true); // Monday 10:00 in Dhaka (UTC+6)
  assert.equal(isInWindow(dhaka, at('2026-11-09T02:30:00Z')), false); // 08:30
  assert.equal(isInWindow(dhaka, at('2026-11-09T11:00:00Z')), false); // 17:00 sharp = closed
  assert.equal(isInWindow(dhaka, at('2026-11-09T10:59:00Z')), true);
  assert.equal(isInWindow(dhaka, at('2026-11-14T05:00:00Z')), false); // Saturday
});

test('overnight window belongs to the day it starts on', () => {
  const fri: BotSchedule = { enabled: true, timezone: 'UTC', windows: [{ days: [5], start: '22:00', end: '06:00' }] };
  assert.equal(isInWindow(fri, at('2026-11-13T23:00:00Z')), true); // Friday night
  assert.equal(isInWindow(fri, at('2026-11-14T02:00:00Z')), true); // Saturday early morning
  assert.equal(isInWindow(fri, at('2026-11-14T06:00:00Z')), false); // ends at 06:00
  assert.equal(isInWindow(fri, at('2026-11-12T23:00:00Z')), false); // Thursday night
  assert.equal(isInWindow(fri, at('2026-11-14T23:00:00Z')), false); // Saturday night
});

test('disabled, empty and invalid-zone schedules never throw', () => {
  assert.equal(isInWindow(undefined), false);
  assert.equal(isInWindow({ ...weekdays, enabled: false }, at('2026-11-09T10:00:00Z')), false);
  assert.equal(isInWindow({ ...weekdays, windows: [] }, at('2026-11-09T10:00:00Z')), false);
  assert.equal(isInWindow({ ...weekdays, timezone: 'Mars/Olympus' }, at('2026-11-09T10:00:00Z')), true); // falls back to UTC
});

test('nextTransition finds the next open/close moment', () => {
  const a = nextTransition(weekdays, at('2026-11-09T08:00:00Z'))!; // Monday before opening
  assert.equal(a.entering, true);
  assert.equal(a.at.toISOString(), '2026-11-09T09:00:00.000Z');
  const b = nextTransition(weekdays, at('2026-11-09T10:00:00Z'))!;
  assert.equal(b.entering, false);
  assert.equal(b.at.toISOString(), '2026-11-09T17:00:00.000Z');
  const c = nextTransition(weekdays, at('2026-11-13T17:30:00Z'))!; // Friday after closing -> Monday
  assert.equal(c.at.toISOString(), '2026-11-16T09:00:00.000Z');
  assert.equal(nextTransition({ ...weekdays, enabled: false }), null);
});

test('schedule validation', () => {
  const ok = normalizeSchedule({ enabled: true, timezone: 'Asia/Dhaka', windows: [{ days: [3, 1, 1], start: '09:00', end: '17:00' }] });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.value.windows[0].days, [1, 3]);

  const bad = (input: unknown) => assert.equal(normalizeSchedule(input).ok, false, JSON.stringify(input));
  bad(null);
  bad({ enabled: true, timezone: 'Nope/Zone', windows: [{ days: [1], start: '09:00', end: '10:00' }] });
  bad({ enabled: true, timezone: 'UTC', windows: [] });
  bad({ enabled: true, timezone: 'UTC', windows: [{ days: [1], start: '09:00', end: '09:00' }] });
  bad({ enabled: true, timezone: 'UTC', windows: [{ days: [1], start: '09:00', end: '09:03' }] });
  bad({ enabled: true, timezone: 'UTC', windows: [{ days: [7], start: '09:00', end: '10:00' }] });
  bad({ enabled: true, timezone: 'UTC', windows: [{ days: [], start: '09:00', end: '10:00' }] });
  bad({ enabled: true, timezone: 'UTC', windows: [{ days: [1], start: '9:00', end: '10:00' }] });
  bad({ enabled: true, timezone: 'UTC', windows: Array.from({ length: 8 }, () => ({ days: [1], start: '09:00', end: '10:00' })) });
  assert.equal(normalizeSchedule({ enabled: false, timezone: 'UTC', windows: [] }).ok, true); // off + empty is fine
});

test('day and window formatting', () => {
  assert.equal(formatDays([1, 2, 3, 4, 5]), 'Mon–Fri');
  assert.equal(formatDays([0, 6]), 'Sat, Sun');
  assert.equal(formatDays([0, 1, 2, 3, 4, 5, 6]), 'Every day');
  assert.equal(formatDays([1, 3, 5]), 'Mon, Wed, Fri');
  assert.equal(formatDays([5, 6, 0]), 'Fri–Sun');
  assert.equal(describeWindow({ days: [5], start: '22:00', end: '06:00' }), 'Fri 22:00–06:00 (overnight)');
});

// ---------------------------------------------------------------------------------------------
// scheduler
// ---------------------------------------------------------------------------------------------
function schedulerHarness() {
  const state = { now: at('2026-11-09T08:00:00Z'), active: false, starts: 0, stops: 0, failStart: 0, notes: [] as string[] };
  const s = new BotScheduler({
    now: () => state.now,
    isActive: () => state.active,
    async start() {
      state.starts++;
      if (state.failStart > 0) { state.failStart--; return { ok: false, error: 'at capacity' }; }
      state.active = true;
      return { ok: true };
    },
    stop() { state.stops++; state.active = false; },
    note: (_p, action) => { state.notes.push(action); },
  });
  const profile = (schedule: BotSchedule): ScheduledProfile => ({ id: 'b1', userId: 'u1', name: 'Bot', schedule });
  return { state, s, profile };
}
const tickAt = async (h: ReturnType<typeof schedulerHarness>, iso: string) => { h.state.now = at(iso); await h.s.tick(); };

test('scheduler starts when a window opens and stops when it closes', async () => {
  const h = schedulerHarness();
  h.s.set(h.profile(weekdays), 'b1');
  await tickAt(h, '2026-11-09T08:00:00Z'); // outside: first look, nothing happens
  assert.equal(h.state.starts, 0);
  await tickAt(h, '2026-11-09T09:00:00Z');
  assert.equal(h.state.starts, 1);
  await tickAt(h, '2026-11-09T09:00:30Z');
  assert.equal(h.state.starts, 1);
  await tickAt(h, '2026-11-09T17:00:00Z');
  assert.equal(h.state.stops, 1);
  assert.deepEqual(h.state.notes, ['Schedule: started', 'Schedule: stopped']);
});

test('scheduler catches up inside a window but never stops anything on first look', async () => {
  const h = schedulerHarness();
  h.s.set(h.profile(weekdays), 'b1');
  await tickAt(h, '2026-11-09T10:00:00Z'); // inside, not running -> start
  assert.equal(h.state.starts, 1);

  const h2 = schedulerHarness();
  h2.state.active = true; // someone started it manually outside the window
  h2.s.set(h2.profile(weekdays), 'b1');
  await tickAt(h2, '2026-11-09T20:00:00Z');
  assert.equal(h2.state.stops, 0);
});

test('a manual stop inside a window is respected until the next window', async () => {
  const h = schedulerHarness();
  h.s.set(h.profile(weekdays), 'b1');
  await tickAt(h, '2026-11-09T09:00:00Z');
  h.state.active = false; // owner stops the bot at lunch
  await tickAt(h, '2026-11-09T12:00:00Z');
  await tickAt(h, '2026-11-09T12:00:30Z');
  assert.equal(h.state.starts, 1);
  await tickAt(h, '2026-11-09T17:30:00Z');
  await tickAt(h, '2026-11-10T09:00:00Z'); // next day's window
  assert.equal(h.state.starts, 2);
});

test('failed starts are retried, then reported once', async () => {
  const h = schedulerHarness();
  h.s.set(h.profile(weekdays), 'b1');
  h.state.failStart = 2;
  await tickAt(h, '2026-11-09T08:59:00Z');
  await tickAt(h, '2026-11-09T09:00:00Z'); // attempt 1 fails
  await tickAt(h, '2026-11-09T09:00:30Z'); // attempt 2 fails
  await tickAt(h, '2026-11-09T09:01:00Z'); // attempt 3 succeeds
  assert.equal(h.state.starts, 3);
  assert.equal(h.state.active, true);
  assert.deepEqual(h.state.notes, ['Schedule: start delayed', 'Schedule: started']);

  const h2 = schedulerHarness();
  h2.s.set(h2.profile(weekdays), 'b1');
  h2.state.failStart = 99;
  await tickAt(h2, '2026-11-09T08:59:00Z');
  for (let i = 0; i < 8; i++) await tickAt(h2, `2026-11-09T09:0${i}:00Z`);
  assert.equal(h2.state.starts, 5); // gives up after 5 tries
  assert.equal(h2.state.notes.at(-1), 'Schedule: start failed');
});

test('changing the schedule re-evaluates; turning it off stops tracking', async () => {
  const h = schedulerHarness();
  h.s.set(h.profile({ ...weekdays, windows: [{ days: [1], start: '20:00', end: '21:00' }] }), 'b1');
  await tickAt(h, '2026-11-09T10:00:00Z');
  assert.equal(h.state.starts, 0);
  h.s.set(h.profile(weekdays), 'b1'); // edited so that 10:00 is now inside
  await tickAt(h, '2026-11-09T10:00:30Z');
  assert.equal(h.state.starts, 1);
  h.s.set(h.profile({ ...weekdays, enabled: false }), 'b1');
  assert.equal(h.s.size(), 0);
});

// ---------------------------------------------------------------------------------------------
// Discord alerts
// ---------------------------------------------------------------------------------------------
const HOOK = 'https://discord.com/api/webhooks/123456789012345678/abcDEF_ghijklmnopqrstuvwxyz0123456789-ABC';

test('only real Discord webhook URLs are accepted', () => {
  const ok = validateDiscordWebhookUrl(`${HOOK}?wait=true#x`);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.url, HOOK); // query and hash are dropped
  assert.equal(validateDiscordWebhookUrl(HOOK.replace('discord.com', 'discordapp.com').replace('/api/', '/api/v10/')).ok, true);

  for (const bad of [
    HOOK.replace('https', 'http'),
    HOOK.replace('discord.com', 'discord.com.evil.example'),
    HOOK.replace('discord.com', 'evil.example'),
    'https://discord.com@evil.example/api/webhooks/123456789012345678/abcDEF_ghijklmnopqrstuvwxyz0123456789',
    HOOK.replace('discord.com', 'discord.com:8443'),
    'https://discord.com/api/webhooks/abc/def',
    'https://169.254.169.254/api/webhooks/123456789012345678/abcDEF_ghijklmnopqrstuvwxyz0123456789',
    'not a url',
    '',
    42,
  ]) {
    assert.equal(validateDiscordWebhookUrl(bad as any).ok, false, String(bad));
  }
});

test('alert settings and message building', () => {
  const n = normalizeNotifications({ discordEnabled: true, events: { kicked: false } });
  assert.equal(n.ok, true);
  if (n.ok) {
    assert.deepEqual(n.value.events, { online: true, offline: true, kicked: false, error: true });
    assert.equal(shouldNotify(n.value, true, 'online'), true);
    assert.equal(shouldNotify(n.value, true, 'kicked'), false);
    assert.equal(shouldNotify(n.value, false, 'online'), false); // no webhook saved
  }
  assert.equal(shouldNotify({ discordEnabled: false, events: { online: true, offline: true, kicked: true, error: true } }, true, 'online'), false);
  assert.equal(normalizeNotifications('x').ok, false);

  const p = buildDiscordPayload('kicked', { botName: '@everyone Farm', host: 'play.example.org', port: 25565, detail: 'x'.repeat(5000) });
  assert.deepEqual(p.allowed_mentions.parse, []); // can never ping anyone
  assert.ok(p.embeds[0].description!.length <= 900);
  assert.equal(p.embeds[0].fields[0].value, 'play.example.org:25565');
});

test('alerts are throttled so a flapping bot cannot flood a channel', () => {
  const t = new NotifyThrottle(4_000, 60_000, 3);
  assert.equal(t.allow('b', 'kicked', 0), true);
  assert.equal(t.allow('b', 'online', 1_000), false); // too soon after the previous message
  assert.equal(t.allow('b', 'online', 5_000), true);
  assert.equal(t.allow('b', 'kicked', 10_000), false); // same event within a minute
  assert.equal(t.allow('b', 'kicked', 70_000), true);
  assert.equal(t.allow('b', 'online', 80_000), false); // hourly cap of 3 reached
  assert.equal(t.allow('other', 'online', 80_000), true); // other bots are unaffected
});

test('sending maps failures to messages that never contain the secret URL', async () => {
  const respond = (status: number): typeof fetch => (async () => new Response(null, { status })) as any;
  assert.deepEqual(await sendDiscord(HOOK, {}, { fetchImpl: respond(204) }), { ok: true });
  for (const status of [404, 429, 500]) {
    const r = await sendDiscord(HOOK, {}, { fetchImpl: respond(status) });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.includes('abcDEF'), false);
  }
  const boom = await sendDiscord(HOOK, {}, { fetchImpl: (async () => { throw new Error(`connect to ${HOOK} failed`); }) as any });
  assert.equal(boom.ok, false);
  if (!boom.ok) assert.equal(boom.error.includes('abcDEF'), false);
  const bad = await sendDiscord('https://evil.example/x', {}, { fetchImpl: respond(204) });
  assert.equal(bad.ok, false);
});

// ---------------------------------------------------------------------------------------------
// availability stats
// ---------------------------------------------------------------------------------------------
const NOW = Date.UTC(2026, 10, 10, 12, 0, 0);

test('sessions open and close idempotently and count uptime', () => {
  const st = emptyStats('b1', 'u1', NOW - 5 * HOUR);
  openSession(st, NOW - 3 * HOUR);
  openSession(st, NOW - 2 * HOUR); // already open: ignored
  assert.equal(st.sessions, 1);
  closeSession(st, NOW - HOUR);
  closeSession(st, NOW); // already closed: ignored
  assert.equal(st.totalUptimeSec, 2 * 3600);
  assert.equal(st.history[0].e, NOW - HOUR);
});

test('24h ribbon: no data before the first session, partial availability, null when empty', () => {
  const st = emptyStats('b1', 'u1');
  openSession(st, NOW - 3 * HOUR);
  closeSession(st, NOW - HOUR);
  const r = buildRibbon(st.history, NOW);
  assert.equal(r.cells.length, 48);
  assert.equal(r.cells[0], null);
  assert.equal(r.cells[41], null);
  assert.equal(r.cells[42], 1);
  assert.equal(r.cells[45], 1);
  assert.equal(r.cells[46], 0);
  assert.equal(r.cells[47], 0);
  assert.ok(Math.abs(r.availability! - 2 / 3) < 1e-9); // 2h online of the 3h observed

  const empty = buildRibbon([], NOW);
  assert.ok(empty.cells.every((c) => c === null));
  assert.equal(empty.availability, null);
});

test('an open session counts up to now in the summary', () => {
  const st = emptyStats('b1', 'u1');
  openSession(st, NOW - 2 * HOUR);
  const s = summarize(st, NOW);
  assert.equal(s.totalUptimeSec, 2 * 3600);
  assert.equal(s.availability24h, 1);
  assert.equal(s.ribbon.at(-1), 1);
  assert.equal(s.daily.length, 7);
  assert.equal(s.daily[0], null);
  assert.equal(s.daily.at(-1), 1);
});

test('sessions left open by a crash are closed at the last heartbeat', () => {
  const st = emptyStats('b1', 'u1', NOW - 4 * HOUR);
  openSession(st, NOW - 5 * HOUR);
  st.updatedAt = NOW - 4 * HOUR; // last heartbeat
  closeStaleSessions(st, NOW);
  assert.equal(st.history[0].e, NOW - 4 * HOUR);
  assert.equal(st.totalUptimeSec, 3600);
});

function memoryPersistence(initial: BotStats[] = []) {
  const db = new Map(initial.map((s) => [s.profileId, JSON.parse(JSON.stringify(s)) as BotStats]));
  const saved: string[] = [];
  const p: StatsPersistence = {
    async load(ids) { return new Map(ids.filter((i) => db.has(i)).map((i) => [i, JSON.parse(JSON.stringify(db.get(i))) as BotStats])); },
    async save(st) { saved.push(st.profileId); db.set(st.profileId, JSON.parse(JSON.stringify(st))); },
  };
  return { db, saved, p };
}

test('store keeps events in order, persists them and flushes before exit', async () => {
  let clock = NOW;
  const m = memoryPersistence();
  const store = new StatsStore(m.p, { now: () => clock, saveDelayMs: 10_000 });
  store.onOnline('b1', 'u1');
  clock += HOUR;
  store.onOffline('b1', 'u1', 'kicked'); // not awaited on purpose: order must still hold
  clock += 30 * 60_000;
  store.onOnline('b1', 'u1', { reconnect: true });
  await store.flush();
  const doc = m.db.get('b1')!;
  assert.equal(doc.sessions, 2);
  assert.equal(doc.kicks, 1);
  assert.equal(doc.reconnects, 1);
  assert.equal(doc.history.length, 2);
  assert.equal(doc.history[0].e, NOW + HOUR);
  assert.equal(doc.history[1].e, null);
  assert.equal(doc.totalUptimeSec, 3600);
});

test('store: unknown bots have empty stats, load errors never throw, stale sessions are closed on load', async () => {
  const store = new StatsStore(memoryPersistence().p, { now: () => NOW });
  const s = await store.summary('nope', 'u1');
  assert.equal(s.availability24h, null);
  assert.ok(s.ribbon.every((c) => c === null));

  const broken = new StatsStore({ load: async () => { throw new Error('offline'); }, save: async () => {} }, { now: () => NOW });
  assert.equal((await broken.summary('x', 'u1')).sessions, 0);

  const stale = emptyStats('b9', 'u1', NOW - 3 * HOUR);
  openSession(stale, NOW - 6 * HOUR);
  stale.updatedAt = NOW - 3 * HOUR;
  const store2 = new StatsStore(memoryPersistence([stale]).p, { now: () => NOW });
  const sum = await store2.summary('b9', 'u1');
  assert.equal(sum.totalUptimeSec, 3 * 3600);
  assert.equal(sum.lastOfflineAt, new Date(NOW - 3 * HOUR).toISOString());
});

test('history older than two weeks is pruned', () => {
  const st = emptyStats('b1', 'u1');
  openSession(st, NOW - 20 * DAY);
  closeSession(st, NOW - 19 * DAY);
  openSession(st, NOW - HOUR);
  assert.equal(st.history.length, 1);
});

// ---------------------------------------------------------------------------------------------
// support requests and settings
// ---------------------------------------------------------------------------------------------
test('support request validation', () => {
  const have = { botLimit: 3, featureLimit: 5 };
  const ok = validateSupportInput({ type: 'bot_limit', requestedValue: 6, message: 'I run six community servers.' }, have);
  assert.equal(ok.ok, true);
  assert.equal(validateSupportInput({ type: 'bot_limit', requestedValue: 3, message: 'I run six community servers.' }, have).ok, false); // not higher
  assert.equal(validateSupportInput({ type: 'bot_limit', requestedValue: 500, message: 'I run six community servers.' }, have).ok, false);
  assert.equal(validateSupportInput({ type: 'bot_limit', message: 'I run six community servers.' }, have).ok, false);
  assert.equal(validateSupportInput({ type: 'feature_limit', requestedValue: 6, message: 'short' }, have).ok, false);
  assert.equal(validateSupportInput({ type: 'nope', message: 'long enough message' }, have).ok, false);
  const general = validateSupportInput({ type: 'general', requestedValue: 99, message: 'My bot keeps getting kicked.\r\n\r\n\r\n\r\nPlease help' }, have);
  assert.equal(general.ok, true);
  if (general.ok) {
    assert.equal(general.value.requestedValue, undefined);
    assert.equal(general.value.message.includes('\r'), false);
    assert.equal(general.value.message.includes('\n\n\n'), false);
  }
});

test('support resolution validation', () => {
  const req: SupportRequest = {
    id: 'sr1', userId: 'u1', userEmail: 'a@b.co', type: 'bot_limit', requestedValue: 6, currentValue: 3,
    message: 'please', status: 'open', createdAt: new Date().toISOString(),
  };
  const approve = validateResolution({ action: 'approve' }, req);
  assert.equal(approve.ok && approve.value.value, 6); // defaults to what was asked
  const custom = validateResolution({ action: 'approve', value: 4, note: 'Starting smaller.' }, req);
  assert.equal(custom.ok && custom.value.value, 4);
  assert.equal(validateResolution({ action: 'approve', value: 0 }, req).ok, false);
  assert.equal(validateResolution({ action: 'maybe' }, req).ok, false);
  assert.equal(validateResolution({ action: 'reject' }, { ...req, status: 'approved' }).ok, false);
  const reject = validateResolution({ action: 'reject', note: 'Not now' }, req);
  assert.equal(reject.ok && reject.value.value, undefined);
  const general = validateResolution({ action: 'approve' }, { ...req, type: 'general', requestedValue: undefined });
  assert.equal(general.ok && general.value.value, undefined);
});

test('settings patches are validated; public view hides nothing sensitive', () => {
  const base = { ...globalSettings };
  assert.equal(sanitizeSettingsPatch({ defaultBotLimit: '5' }, base).ok, false); // wrong type is an error, not ignored
  assert.equal(sanitizeSettingsPatch({ supportEmail: 'not-an-email' }, base).ok, false);
  assert.equal(sanitizeSettingsPatch({ announcementLevel: 'loud' }, base).ok, false);
  assert.equal(sanitizeSettingsPatch({ announcementEnabled: true }, { ...base, announcementMessage: '' }).ok, false); // needs text
  const good = sanitizeSettingsPatch(
    { announcementEnabled: true, announcementMessage: '  Planned downtime\u0000 tonight  ', announcementLevel: 'warning', unknownKey: 1, supportEmail: 'help@example.org' },
    base
  );
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.patch.announcementMessage, 'Planned downtime tonight');
    assert.equal(good.patch.supportEmail, 'help@example.org');
    assert.equal('unknownKey' in good.patch, false);
  }

  const view = publicSettingsView({ ...base, announcementEnabled: false, announcementMessage: 'x', maintenanceMode: true });
  assert.equal(view.announcement, null);
  assert.equal(view.maintenance.enabled, true);
  assert.deepEqual(Object.keys(view).sort(), ['allowPublicSubmissions', 'allowRegistrations', 'announcement', 'maintenance', 'supportEmail']);
  assert.equal(globalSettings.supportEmail, (process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL || 'wingxmc26@gmail.com').trim());
});

// ---------------------------------------------------------------------------------------------
// profile input: schedule, alerts and the write-only webhook
// ---------------------------------------------------------------------------------------------
test('profile sanitizer handles schedule, alert settings and the write-only webhook', () => {
  const run = (input: any) => sanitizeProfileInput(input, { partial: true, accessibleFeatures: [] });

  const sched = run({ schedule: { enabled: true, timezone: 'Asia/Dhaka', windows: [{ days: [1], start: '09:00', end: '18:00' }] } });
  assert.equal(sched.ok && sched.value.data.schedule?.timezone, 'Asia/Dhaka');
  assert.equal(run({ schedule: { enabled: true, timezone: 'UTC', windows: [] } }).ok, false);

  const hook = run({ discordWebhookUrl: `${HOOK}?x=1`, notifications: { discordEnabled: true } });
  assert.equal(hook.ok && hook.value.discordWebhookUrl, HOOK);
  assert.equal(hook.ok && hook.value.data.notifications?.discordEnabled, true);
  assert.equal(run({ discordWebhookUrl: 'https://evil.example/hook' }).ok, false);

  const keep = run({ discordWebhookUrl: '  ' });
  assert.equal(keep.ok && keep.value.discordWebhookUrl, undefined); // blank = keep what is stored
  const remove = run({ discordWebhookUrl: null });
  assert.equal(remove.ok && remove.value.discordWebhookUrl, null);

  const sneaky = run({ hasDiscordWebhook: true, name: 'Farm' });
  assert.equal(sneaky.ok && 'hasDiscordWebhook' in sneaky.value.data, false); // server-owned flag cannot be set by clients
});

test('listed administrators need a verified email', async () => {
  const { isListedAdmin } = await import('../admins.ts');
  assert.equal(isListedAdmin('argongemini06@gmail.com', true), true);
  assert.equal(isListedAdmin('JakirTeach323@gmail.com', true), true);
  assert.equal(isListedAdmin('argongemini06@gmail.com', false), false);
  assert.equal(isListedAdmin('someone@else.com', true), false);
});

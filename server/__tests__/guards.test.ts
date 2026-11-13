import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateAddress, assertPublicHost, validateHostFormat, validatePort } from '../netGuard.ts';
import { encryptSecret, decryptSecret } from '../secrets.ts';
import { TokenBucket } from '../rateLimit.ts';

test('private / internal addresses are detected', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.16.5.5', '172.31.255.255', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test('hosts resolving to internal addresses are rejected', async () => {
  const bad = await assertPublicHost('evil.example', { allowPrivate: false, lookup: async () => ['10.0.0.5'] });
  assert.equal(bad.ok, false);
  const good = await assertPublicHost('play.example', { allowPrivate: false, lookup: async () => ['93.184.216.34'] });
  assert.equal(good.ok, true);
  const lit = await assertPublicHost('169.254.169.254', { allowPrivate: false });
  assert.equal(lit.ok, false);
});

test('host and port validation', () => {
  assert.equal(validateHostFormat('play.hypixel.net'), null);
  assert.notEqual(validateHostFormat('bad host!'), null);
  assert.equal(validatePort('25565'), 25565);
  assert.equal(validatePort(70000), null);
});

test('secrets round-trip and are tamper-evident', () => {
  process.env.SECRETS_KEY = 'test-key';
  const blob = encryptSecret('hunter2');
  assert.notEqual(blob, 'hunter2');
  assert.equal(decryptSecret(blob), 'hunter2');
  const parts = blob.split(':');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptSecret(parts.join(':')));
});

test('token bucket throttles bursts', () => {
  const b = new TokenBucket(2, 0.001);
  assert.equal(b.take(), true);
  assert.equal(b.take(), true);
  assert.equal(b.take(), false);
});

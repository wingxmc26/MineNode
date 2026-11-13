import crypto from 'node:crypto';

/**
 * AES-256-GCM encryption for credentials stored server-side (bot login
 * passwords, secret feature settings). Key material, in order of preference:
 *   1. SECRETS_KEY env var (recommended)
 *   2. the Firebase service-account private key
 *   3. a weak, project-derived fallback (a warning is printed once)
 */
let warned = false;

function keyMaterial(): string {
  if (process.env.SECRETS_KEY) return process.env.SECRETS_KEY;
  try {
    const sa = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (sa) {
      const parsed = JSON.parse(sa);
      if (parsed.private_key) return parsed.private_key;
    }
  } catch { /* ignore */ }
  if (!warned) {
    warned = true;
    console.warn('[Secrets] SECRETS_KEY is not set; using a weak derived key. Set SECRETS_KEY to a long random string.');
  }
  return `minenode-fallback:${process.env.VITE_FIREBASE_PROJECT_ID || 'local'}`;
}

function key(): Buffer {
  return crypto.createHash('sha256').update(keyMaterial()).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

export function decryptSecret(blob: string): string {
  const [v, iv, tag, ct] = String(blob).split(':');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Unsupported secret format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}

import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from './errors.js';

function v4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    a >= 224
  );
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return v4Private(ip);
  const l = ip.toLowerCase();
  if (l === '::1' || l === '::') return true;
  if (l.startsWith('::ffff:')) {
    const t = l.slice(7);
    if (net.isIPv4(t)) return v4Private(t);
  }
  return /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
}

/**
 * Prevents the hosted bots from being used to reach internal infrastructure (SSRF).
 * Resolves A/AAAA and the Minecraft SRV record and rejects private/reserved targets.
 * Residual risk: DNS rebinding between this check and the actual connection.
 */
export async function assertPublicHost(host: string): Promise<void> {
  if (/(^localhost$|\.local$|\.internal$|\.localhost$)/i.test(host)) {
    throw new HttpError(400, 'Host points to a private or reserved address');
  }
  const ips: string[] = [];
  if (net.isIP(host)) {
    ips.push(host);
  } else {
    try {
      const r = await dns.lookup(host, { all: true });
      ips.push(...r.map((x) => x.address));
    } catch {
      throw new HttpError(400, 'Server address could not be resolved');
    }
    try {
      const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
      for (const s of srv) {
        if (net.isIP(s.name)) ips.push(s.name);
        else {
          try {
            const r = await dns.lookup(s.name, { all: true });
            ips.push(...r.map((x) => x.address));
          } catch { /* ignore unresolved SRV target */ }
        }
      }
    } catch { /* no SRV record */ }
  }
  if (ips.some(isPrivateIp)) throw new HttpError(400, 'Host points to a private or reserved address');
}

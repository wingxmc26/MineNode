import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Guards against SSRF / internal port scanning: bots may only connect to
 * public Minecraft servers, never to loopback, LAN, link-local or cloud
 * metadata addresses. Set ALLOW_PRIVATE_HOSTS=true to disable (local dev).
 */

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3], // multicast + reserved (224.0.0.0 - 255.255.255.255)
];

export function isPrivateAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) >>> 0 === (ipv4ToInt(base) & mask) >>> 0;
    });
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (/^f[cd]/.test(lower)) return true; // fc00::/7 unique local
    if (/^fe[89ab]/.test(lower)) return true; // fe80::/10 link-local
    if (lower.startsWith('ff')) return true; // multicast
    return false;
  }
  return true; // not an IP at all -> treat as unsafe
}

export function validateHostFormat(host: string): string | null {
  if (!host || typeof host !== 'string') return 'Server hostname is required.';
  if (host.length > 253) return 'Server hostname is too long.';
  if (net.isIP(host)) return null;
  if (!/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(host)) {
    return 'Server hostname contains invalid characters.';
  }
  return null;
}

export function validatePort(port: unknown): number | null {
  const n = Number(port);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

export type HostCheck = { ok: true; addresses: string[] } | { ok: false; error: string };

export async function assertPublicHost(
  host: string,
  opts: { allowPrivate?: boolean; lookup?: (h: string) => Promise<string[]> } = {}
): Promise<HostCheck> {
  const formatError = validateHostFormat(host);
  if (formatError) return { ok: false, error: formatError };

  const allowPrivate = opts.allowPrivate ?? process.env.ALLOW_PRIVATE_HOSTS === 'true';

  let addresses: string[];
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = opts.lookup
        ? await opts.lookup(host)
        : (await dns.lookup(host, { all: true })).map((r) => r.address);
    } catch (e: any) {
      return { ok: false, error: `Cannot resolve server address "${host}". Please verify the server IP/domain.` };
    }
  }

  if (!allowPrivate && addresses.some(isPrivateAddress)) {
    return { ok: false, error: 'Connections to private, loopback or internal network addresses are not allowed.' };
  }
  return { ok: true, addresses };
}

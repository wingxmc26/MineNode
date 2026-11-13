/**
 * Procedural 8x8 "player head" for every bot, derived from its in-game name. The same name always gives the
 * same face, nothing is fetched from the network and no username leaves the browser.
 */

export interface FacePixel { x: number; y: number; fill: string }
export interface Face { background: string; pixels: FacePixel[] }

const SKIN = ['#f1c7a3', '#e2ab82', '#c98f66', '#a8714d', '#8a5a3c', '#fbd9bf'];
const HAIR = ['#3b2a1a', '#241810', '#6b4423', '#b8862e', '#d9c07a', '#7a2f23', '#4a4f57', '#1b1d22'];
const EYE = ['#3f6fd1', '#2f8f5b', '#6b4a2b', '#7a56c9', '#2b2f36'];

/** FNV-1a: small, stable and good enough to spread names over palettes. */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function rng(seed: number) {
  let s = seed || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0xffffffff;
  };
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * (1 + amount))));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

const cache = new Map<string, Face>();

export function faceFor(name: string): Face {
  const key = (name || '?').toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;

  const rand = rng(hash(key));
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length) % list.length];
  const skin = pick(SKIN);
  const hair = pick(HAIR);
  const eye = pick(EYE);
  const skinShadow = shade(skin, -0.14);
  const px: FacePixel[] = [];
  const put = (x: number, y: number, fill: string) => px.push({ x, y, fill });

  // Hair: always a full top row, then a fringe of random depth, sometimes with side locks.
  for (let x = 0; x < 8; x++) put(x, 0, hair);
  for (let x = 0; x < 8; x++) if (rand() < 0.62 || x === 0 || x === 7) put(x, 1, hair);
  const sideLocks = rand() < 0.55;
  if (sideLocks) for (const y of [2, 3]) { put(0, y, hair); put(7, y, hair); }

  // Eyes: white + coloured pupil on each side (the classic two-pixel eyes).
  put(1, 4, '#ffffff'); put(2, 4, eye);
  put(5, 4, eye); put(6, 4, '#ffffff');

  // Nose and mouth.
  put(3, 5, skinShadow); put(4, 5, skinShadow);
  const mouth = rand() < 0.5 ? '#8a4b3a' : '#7a3f3a';
  put(3, 6, mouth); put(4, 6, mouth);
  if (rand() < 0.35) { put(2, 6, skinShadow); put(5, 6, skinShadow); } // stubble / smile lines

  const face: Face = { background: skin, pixels: px };
  cache.set(key, face);
  return face;
}

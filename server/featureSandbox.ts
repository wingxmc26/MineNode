import JSZip from 'jszip';
import type { FeatureManifest } from '../src/types.js';

export { FeatureRuntime } from './featureRuntime.ts';
export type { SandboxedFeatureInstance } from './featureRuntime.ts';

export const MAX_CODE_BYTES = 50_000; // matches the previous feature package size limit
const MAX_ZIP_ENTRIES = 50;
const MAX_MANIFEST_BYTES = 16_000;

const ALLOWED_PERMISSIONS = ['chat', 'movement', 'events', 'status'];

/**
 * Static checks are only a first-pass filter (they give authors early, readable
 * errors). Real isolation is provided by the worker + vm sandbox in
 * featureRuntime.ts / featureWorker.mjs.
 */
const FORBIDDEN_PATTERNS: RegExp[] = [
  /\bprocess\b/,
  /\brequire\s*\(/,
  /\bimport\s*[(\s{*]/,
  /\bchild_process\b/,
  /\b__dirname\b/,
  /\b__filename\b/,
  /\bglobalThis\b/,
  /\.\s*constructor\b/,
  /\b__proto__\b/,
  /\beval\s*\(/,
  /\bFunction\s*\(/,
];

export function validateFeaturePackage(manifestJson: string, code: string): { valid: boolean; manifest?: FeatureManifest; error?: string } {
  try {
    const manifest: FeatureManifest = JSON.parse(manifestJson);
    if (!manifest || typeof manifest !== 'object') return { valid: false, error: 'Manifest must be a JSON object.' };
    if (!manifest.name || typeof manifest.name !== 'string' || manifest.name.trim().length === 0 || manifest.name.length > 64) {
      return { valid: false, error: 'Manifest needs a "name" (1-64 characters).' };
    }
    if (!manifest.version || typeof manifest.version !== 'string' || manifest.version.length > 16) {
      return { valid: false, error: 'Manifest needs a "version" string (max 16 characters).' };
    }
    if (!manifest.entryPoint || typeof manifest.entryPoint !== 'string' || manifest.entryPoint.length > 64) {
      return { valid: false, error: 'Manifest needs an "entryPoint" string.' };
    }
    if (manifest.description != null && (typeof manifest.description !== 'string' || manifest.description.length > 500)) {
      return { valid: false, error: 'Manifest "description" must be a string up to 500 characters.' };
    }
    if (!Array.isArray(manifest.permissions) || manifest.permissions.length > 10) {
      return { valid: false, error: 'Manifest "permissions" must be an array.' };
    }
    for (const perm of manifest.permissions) {
      if (!ALLOWED_PERMISSIONS.includes(perm)) {
        return { valid: false, error: `Invalid permission "${perm}". Allowed: ${ALLOWED_PERMISSIONS.join(', ')}` };
      }
    }
    if (manifest.configSchema != null) {
      if (typeof manifest.configSchema !== 'object' || Array.isArray(manifest.configSchema)) {
        return { valid: false, error: '"configSchema" must be an object.' };
      }
      for (const [k, v] of Object.entries(manifest.configSchema as Record<string, any>)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(k)) return { valid: false, error: `Invalid config key "${k}".` };
        if (!v || !['string', 'number', 'boolean'].includes(v.type)) {
          return { valid: false, error: `Config "${k}" needs a type of string, number or boolean.` };
        }
      }
    }
    if (!code || typeof code !== 'string' || code.trim().length === 0) {
      return { valid: false, error: 'Entry point file contains no executable code.' };
    }
    if (code.length > MAX_CODE_BYTES) {
      return { valid: false, error: `Entry point is too large (max ${MAX_CODE_BYTES} characters).` };
    }
    for (const pattern of FORBIDDEN_PATTERNS) {
      if (pattern.test(code)) {
        return { valid: false, error: `Feature code uses a forbidden construct: ${pattern.toString()}` };
      }
    }
    return { valid: true, manifest };
  } catch (err: any) {
    return { valid: false, error: `Manifest parse failure: ${err.message}` };
  }
}

function declaredSize(file: any): number | null {
  const n = file?._data?.uncompressedSize;
  return typeof n === 'number' ? n : null;
}

export async function parseZipFeature(buffer: Buffer): Promise<{ valid: boolean; manifest?: FeatureManifest; code?: string; error?: string }> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files);
    if (names.length > MAX_ZIP_ENTRIES) {
      return { valid: false, error: `ZIP contains too many files (max ${MAX_ZIP_ENTRIES}).` };
    }

    const manifestFile = zip.file('manifest.json');
    if (!manifestFile) return { valid: false, error: 'ZIP must contain a manifest.json file at the root.' };
    const mSize = declaredSize(manifestFile);
    if (mSize !== null && mSize > MAX_MANIFEST_BYTES) return { valid: false, error: 'manifest.json is too large.' };

    const manifestContent = await manifestFile.async('string');
    if (manifestContent.length > MAX_MANIFEST_BYTES) return { valid: false, error: 'manifest.json is too large.' };

    let tempManifest: any;
    try { tempManifest = JSON.parse(manifestContent); } catch (e: any) { return { valid: false, error: `Manifest parse failure: ${e.message}` }; }
    const entryPath = typeof tempManifest?.entryPoint === 'string' ? tempManifest.entryPoint : 'index.js';

    const codeFile = zip.file(entryPath);
    if (!codeFile) return { valid: false, error: `Entry point "${entryPath}" not found in ZIP archive.` };
    const cSize = declaredSize(codeFile);
    if (cSize !== null && cSize > MAX_CODE_BYTES * 4) {
      return { valid: false, error: `Entry point is too large (max ${MAX_CODE_BYTES} characters).` };
    }

    const code = await codeFile.async('string');
    const validation = validateFeaturePackage(manifestContent, code);
    if (!validation.valid) return { valid: false, error: validation.error };
    return { valid: true, manifest: validation.manifest, code };
  } catch (err: any) {
    return { valid: false, error: `Failed to unpack ZIP archive: ${err.message}` };
  }
}

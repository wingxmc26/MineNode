import { Request, Response, NextFunction } from 'express';
import { auth, db } from './firebaseAdmin.js';
import { globalSettings } from './settings.ts';
import { ADMIN_EMAILS, isListedAdmin } from './admins.js';

export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'wingxmc26@gmail.com').trim();

export { ADMIN_EMAILS, isListedAdmin };

export interface AuthenticatedUser {
  uid: string;
  email: string;
  role: 'admin' | 'user';
  botLimit: number;
  featureLimit: number;
  emailVerified: boolean;
  /** The account matching ADMIN_EMAIL (verified). It can never be demoted, suspended or deleted. */
  isPrimaryAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

interface CachedUserDoc { data: Record<string, any> | null; exp: number }
const userDocCache = new Map<string, CachedUserDoc>();
const CACHE_TTL_MS = 10_000;

async function getUserDoc(uid: string): Promise<Record<string, any> | null> {
  const hit = userDocCache.get(uid);
  if (hit && hit.exp > Date.now()) return hit.data;
  const snap = await db.collection('users').doc(uid).get();
  const data = snap.exists ? (snap.data() as Record<string, any>) : null;
  userDocCache.set(uid, { data, exp: Date.now() + CACHE_TTL_MS });
  return data;
}

/** Call after any server-side change to a user document so changes apply immediately. */
export function invalidateUserCache(uid?: string) {
  if (uid) userDocCache.delete(uid);
  else userDocCache.clear();
}

export class AuthError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Verifies a Firebase ID token and resolves the platform user (role, limits, suspension). */
export async function authenticateToken(token: string): Promise<AuthenticatedUser> {
  let decoded: any;
  try {
    decoded = await auth.verifyIdToken(token);
  } catch (err: any) {
    throw new AuthError(401, `Authentication validation error: ${err.message}`);
  }

  const email: string = decoded.email || '';
  const uid: string = decoded.uid;
  const emailVerified = decoded.email_verified === true;
  // Only a *verified* address can claim the primary admin account (prevents sign-up squatting).
  const isPrimaryAdmin = emailVerified && email.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  let doc: Record<string, any> | null;
  try {
    doc = await getUserDoc(uid);
  } catch (err: any) {
    throw new AuthError(503, `User directory unavailable: ${err.message}`);
  }

  if (doc && !isPrimaryAdmin) {
    if (doc.isSuspended) {
      throw new AuthError(403, doc.suspendReason
        ? `This account has been suspended: ${doc.suspendReason}`
        : 'This user account has been suspended by an administrator.');
    }
    // "Sign out everywhere" – reject tokens issued before the revocation time.
    if (doc.sessionsRevokedAt && decoded.iat * 1000 < Number(doc.sessionsRevokedAt)) {
      throw new AuthError(401, 'Session expired. Please sign in again.');
    }
  }

  const listedAdmin = isListedAdmin(email, emailVerified);
  const role: 'admin' | 'user' = isPrimaryAdmin || listedAdmin || doc?.role === 'admin' ? 'admin' : 'user';
  return {
    uid,
    email,
    role,
    emailVerified,
    isPrimaryAdmin,
    botLimit: isPrimaryAdmin ? 999 : Number.isFinite(doc?.botLimit) ? doc!.botLimit : globalSettings.defaultBotLimit,
    featureLimit: isPrimaryAdmin ? 999 : Number.isFinite(doc?.featureLimit) ? doc!.featureLimit : globalSettings.defaultFeatureLimit,
  };
}

export async function verifyAuthToken(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return res.status(401).json({ error: 'Empty bearer token' });

  try {
    req.user = await authenticateToken(token);
    return next();
  } catch (err: any) {
    const status = err instanceof AuthError ? err.status : 401;
    return res.status(status).json({ error: err.message });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied: Administrator privileges required.' });
  }
  next();
}

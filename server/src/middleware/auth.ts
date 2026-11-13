import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../firebase-admin.js';
import { config } from '../config.js';
import { HttpError } from '../lib/errors.js';
import { hasPermission, isStaff, type Permission, type Role } from '../lib/permissions.js';
import { col, getConfig, now, type UserDoc } from '../lib/store.js';

export interface AuthUser {
  uid: string;
  email: string;
  role: Role;
  doc: UserDoc;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function syncClaims(uid: string, role: Role) {
  await adminAuth.setCustomUserClaims(uid, { admin: role === 'admin' || role === 'superadmin', role });
}

async function hasSuperadmin(): Promise<boolean> {
  const s = await col.users.where('role', '==', 'superadmin').limit(1).get();
  return !s.empty;
}

/** Verifies the ID token (including revocation) and loads the trusted user record from Firestore. */
export async function authenticate(token: string): Promise<AuthUser> {
  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token, true);
  } catch {
    throw new HttpError(401, 'Invalid or expired session. Please sign in again.');
  }
  const uid = decoded.uid;
  const email = (decoded.email || '').toLowerCase();
  // Bootstrap promotion requires a VERIFIED email, otherwise anyone could register an admin's address.
  const bootstrapCandidate = !!email && decoded.email_verified === true && config.bootstrapAdmins.includes(email);

  const ref = col.users.doc(uid);
  let snap = await ref.get();
  let data: UserDoc;

  if (!snap.exists) {
    const cfg = await getConfig();
    const promote = bootstrapCandidate && !(await hasSuperadmin());
    if (!cfg.registrationOpen && !promote) throw new HttpError(403, 'Registration is currently closed', { code: 'REGISTRATION_CLOSED' });
    data = {
      uid,
      email,
      displayName: (decoded.name as string) || email.split('@')[0] || 'Player',
      role: promote ? 'superadmin' : 'user',
      plan: cfg.defaultPlan,
      status: 'active',
      limits: {},
      settings: { emailNotifications: true },
      createdAt: now(),
      lastSeenAt: now(),
      notificationsReadAt: 0,
    };
    try {
      await ref.create(data);
    } catch {
      snap = await ref.get(); // lost a creation race; use the stored record
      data = snap.data() as UserDoc;
    }
    if (data.role === 'superadmin') await syncClaims(uid, 'superadmin');
  } else {
    data = snap.data() as UserDoc;
    if (bootstrapCandidate && data.role !== 'superadmin' && !(await hasSuperadmin())) {
      data.role = 'superadmin';
      await ref.update({ role: 'superadmin' });
      await syncClaims(uid, 'superadmin');
    } else if (now() - (data.lastSeenAt || 0) > 10 * 60_000) {
      data.lastSeenAt = now();
      ref.update({ lastSeenAt: data.lastSeenAt }).catch(() => undefined);
    }
  }

  if (data.status !== 'active') {
    throw new HttpError(403, data.status === 'banned' ? 'This account has been banned.' : 'This account is suspended.', {
      code: data.status === 'banned' ? 'ACCOUNT_BANNED' : 'ACCOUNT_SUSPENDED',
      reason: data.statusReason ?? null,
    });
  }
  return { uid, email: data.email || email, role: data.role, doc: data };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const h = req.headers.authorization || '';
    const m = /^Bearer (.+)$/i.exec(h);
    if (!m) throw new HttpError(401, 'Authentication required');
    req.user = await authenticate(m[1]);
    next();
  } catch (e) {
    next(e);
  }
}

export const requirePermission =
  (p: Permission) => (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !hasPermission(req.user.role, p)) return next(new HttpError(403, 'You do not have permission to do that'));
    next();
  };

export const requireStaff = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user || !isStaff(req.user.role)) return next(new HttpError(403, 'Staff access required'));
  next();
};

/** Blocks regular users while maintenance mode is active. Staff are exempt. */
export async function maintenanceGuard(req: Request, _res: Response, next: NextFunction) {
  try {
    const cfg = await getConfig();
    if (cfg.maintenanceMode && !(req.user && isStaff(req.user.role))) {
      throw new HttpError(503, cfg.maintenanceMessage, { code: 'MAINTENANCE' });
    }
    next();
  } catch (e) {
    next(e);
  }
}

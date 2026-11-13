import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  auth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  googleProvider,
  fbSignOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  fbUpdateProfile,
  FirebaseUser,
} from '../firebase.js';
import { UserAccount, PublicSettings } from '../types.js';

/** Shown until the server answers, and whenever it can't be reached. */
export const FALLBACK_SUPPORT_EMAIL = 'wingxmc26@gmail.com';
const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  allowRegistrations: true,
  allowPublicSubmissions: true,
  supportEmail: FALLBACK_SUPPORT_EMAIL,
  announcement: null,
  maintenance: { enabled: false, message: '' },
};

interface AuthContextType {
  currentUser: FirebaseUser | null;
  account: UserAccount | null;
  isAdmin: boolean;
  loading: boolean;
  /** Set when the server rejected the session (suspended, revoked, backend down). */
  accountError: string | null;
  publicSettings: PublicSettings;
  loginWithEmail: (e: string, p: string) => Promise<void>;
  registerWithEmail: (e: string, p: string, displayName?: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  getToken: () => Promise<string | null>;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [publicSettings, setPublicSettings] = useState<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);
  const userRef = useRef<FirebaseUser | null>(null);

  const getToken = useCallback(async (): Promise<string | null> => {
    const u = userRef.current;
    if (!u) return null;
    try {
      return await u.getIdToken(); // refreshes automatically when close to expiry
    } catch {
      return null;
    }
  }, []);

  /** fetch() with a fresh Firebase ID token. A 401 forces one token refresh + retry. */
  const authFetch = useCallback(async (url: string, options: RequestInit = {}): Promise<Response> => {
    const send = async (forceRefresh: boolean) => {
      const u = userRef.current;
      const headers = new Headers(options.headers || {});
      if (u) {
        try {
          headers.set('Authorization', `Bearer ${await u.getIdToken(forceRefresh)}`);
        } catch { /* send unauthenticated; the server will answer 401 */ }
      }
      // JSON bodies always need the header, or express.json() silently ignores them.
      if (typeof options.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      return fetch(url, { ...options, headers });
    };
    let res = await send(false);
    if (res.status === 401 && userRef.current) res = await send(true);
    return res;
  }, []);

  const syncBackendAccount = useCallback(async (user: FirebaseUser) => {
    setAccountError(null);
    try {
      const res = await authFetch('/api/auth/me');
      if (res.ok) {
        const b = await res.json();
        setAccount({
          uid: b.uid,
          email: b.email,
          displayName: b.displayName || user.displayName || (b.email || '').split('@')[0],
          role: b.role,
          botLimit: b.botLimit,
          featureLimit: b.featureLimit,
          isSuspended: !!b.isSuspended,
          activeBotsCount: b.activeBotsCount || 0,
          emailVerified: !!b.emailVerified,
          createdAt: b.createdAt,
        });
        return;
      }
      const data = await res.json().catch(() => ({}));
      setAccount(null);
      setAccountError(data.error || `The server rejected this session (HTTP ${res.status}).`);
      // Suspended / revoked sessions must not stay signed in on the client.
      if (res.status === 403 || res.status === 401) await fbSignOut(auth);
    } catch (e: any) {
      setAccount(null);
      setAccountError('Cannot reach the MineNode server. Please try again in a moment.');
    }
  }, [authFetch]);

  // Announcements and maintenance mode can change while someone is looking at the page.
  useEffect(() => {
    const load = () => {
      fetch('/api/settings/public')
        .then(r => (r.ok ? r.json() : null))
        .then(s => s && setPublicSettings({ ...DEFAULT_PUBLIC_SETTINGS, ...s, supportEmail: s.supportEmail || FALLBACK_SUPPORT_EMAIL }))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      userRef.current = user;
      setCurrentUser(user);
      if (user) {
        await syncBackendAccount(user);
      } else {
        setAccount(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [syncBackendAccount]);

  // Keep usage numbers (active bots) and suspension state fresh without a reload.
  useEffect(() => {
    if (!currentUser) return;
    const t = setInterval(() => { void syncBackendAccount(currentUser); }, 60_000);
    return () => clearInterval(t);
  }, [currentUser, syncBackendAccount]);

  const loginWithEmail = async (email: string, pass: string) => {
    setAccountError(null);
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const registerWithEmail = async (email: string, pass: string, displayName?: string) => {
    setAccountError(null);
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    if (displayName && displayName.trim()) {
      await fbUpdateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
    }
    await sendEmailVerification(cred.user).catch(() => {});
    await cred.user.reload().catch(() => {});
    userRef.current = cred.user;
    await syncBackendAccount(cred.user);
  };

  const loginWithGoogle = async () => {
    setAccountError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  };

  const resendVerification = async () => {
    if (userRef.current) await sendEmailVerification(userRef.current);
  };

  const logout = async () => {
    await fbSignOut(auth);
    setAccount(null);
  };

  const refreshAccount = async () => {
    const u = userRef.current;
    if (u) {
      await u.reload().catch(() => {});
      await syncBackendAccount(u);
    }
  };

  const isAdmin = account?.role === 'admin';

  return (
    <AuthContext.Provider
      value={{
        currentUser, account, isAdmin, loading, accountError, publicSettings,
        loginWithEmail, registerWithEmail, loginWithGoogle, resetPassword, resendVerification,
        logout, refreshAccount, getToken, authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from '../firebase';
import { api, ApiError } from './api';
import { connectSocket, disconnectSocket } from './socket';
import type { Profile } from './types';

interface Ctx {
  fbUser: User | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  notice: string | null;
  clearNotice: () => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  can: (p: string) => boolean;
  isStaff: boolean;
}
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const p = await api<Profile>('/me');
      setProfile(p);
      connectSocket();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 403 || e.status === 401)) {
        // Banned, suspended, or registration closed: show the reason on the login page.
        setNotice(e.message);
        setProfile(null);
        await signOut(auth);
      } else {
        setError(e instanceof Error ? e.message : 'Failed to load your account');
      }
    }
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, async (u) => {
      setFbUser(u);
      if (!u) {
        setProfile(null);
        disconnectSocket();
        setLoading(false);
        return;
      }
      setLoading(true);
      await load();
      setLoading(false);
    });
  }, [load]);

  const value = useMemo<Ctx>(() => ({
    fbUser, profile, loading, error, notice,
    clearNotice: () => setNotice(null),
    refresh: load,
    logout: async () => { await signOut(auth); },
    // UI hint only. Every permission is enforced again on the server.
    can: (p) => !!profile?.permissions.includes(p),
    isStaff: !!profile && profile.permissions.length > 0,
  }), [fbUser, profile, loading, error, notice, load]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

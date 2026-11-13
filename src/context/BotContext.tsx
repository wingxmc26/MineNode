import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext.js';
import {
  BotProfile,
  BotLiveState,
  ConsoleLogMessage,
  ChatMessage,
  PlayerInfo,
  InventoryItem,
  CustomFeature,
  BotStatsSummary,
} from '../types.js';

type Result = { success: boolean; message: string };

interface BotContextType {
  profiles: BotProfile[];
  activeStates: Record<string, BotLiveState>;
  selectedProfileId: string | null;
  setSelectedProfileId: (id: string | null) => void;
  /** `loginPassword` is write-only: it is encrypted server-side and never returned. */
  createProfile: (profile: Omit<BotProfile, 'id' | 'userId'> & { loginPassword?: string }) => Promise<string>;
  updateProfile: (profile: BotProfile & { loginPassword?: string }) => Promise<{ restartRequired: boolean }>;
  deleteProfile: (id: string) => Promise<void>;
  startBot: (profile: BotProfile) => Promise<Result>;
  stopBot: (profileId: string) => Promise<Result>;
  restartBot: (profile: BotProfile) => Promise<Result>;
  sendChat: (profileId: string, message: string) => Promise<Result>;
  sendLoginNow: (profileId: string) => Promise<Result>;
  sendMovement: (profileId: string, control: string, state: boolean) => Promise<Result>;
  stopMovement: (profileId: string) => Promise<Result>;
  clearConsole: (profileId: string) => Promise<void>;
  getInventory: (profileId: string) => Promise<InventoryItem[]>;
  updateBotAutomation: (profileId: string, automations: Partial<BotProfile>) => Promise<{ success: boolean; message?: string }>;
  syncPackets: (profileId: string) => Promise<Result>;
  refreshProfiles: () => Promise<void>;
  refreshFeatures: () => Promise<void>;
  /** Availability numbers per bot (24h ribbon, counters). Refreshed every minute. */
  fleetStats: Record<string, BotStatsSummary>;
  refreshFleetStats: () => Promise<void>;
  duplicateProfile: (id: string) => Promise<string>;
  /** Start or stop all bots (or a subset). Resolves with one result per bot. */
  bulkAction: (action: 'start' | 'stop', ids?: string[]) => Promise<{ success: boolean; message: string; results: Array<{ id: string; ok: boolean; message?: string }> }>;
  consoleLogs: Record<string, ConsoleLogMessage[]>;
  chatMessages: Record<string, ChatMessage[]>;
  onlinePlayers: Record<string, PlayerInfo[]>;
  features: CustomFeature[];
  activeBotsCount: number;
}

const BotContext = createContext<BotContextType | null>(null);

const ACTIVE = new Set(['online', 'connecting', 'reconnecting']);

export function BotProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, authFetch, getToken, refreshAccount } = useAuth();
  const [profiles, setProfiles] = useState<BotProfile[]>([]);
  const [activeStates, setActiveStates] = useState<Record<string, BotLiveState>>({});
  const [consoleLogs, setConsoleLogs] = useState<Record<string, ConsoleLogMessage[]>>({});
  const [chatMessages, setChatMessages] = useState<Record<string, ChatMessage[]>>({});
  const [onlinePlayers, setOnlinePlayers] = useState<Record<string, PlayerInfo[]>>({});
  const [features, setFeatures] = useState<CustomFeature[]>([]);
  const [fleetStats, setFleetStats] = useState<Record<string, BotStatsSummary>>({});
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedProfileId;

  const json = useCallback(async (url: string, method: string, body?: unknown) => {
    const res = await authFetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }, [authFetch]);

  // ---- Real-time channel (authenticated). One socket per signed-in user. ----------------------
  useEffect(() => {
    if (!currentUser) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      return;
    }
    const s = io({
      transports: ['websocket', 'polling'],
      reconnectionAttempts: Infinity,
      reconnectionDelayMax: 10_000,
      // Called on every (re)connect so the token is always fresh.
      auth: (cb) => { void getToken().then((token) => cb({ token })); },
    });
    socketRef.current = s;

    const join = () => { if (selectedRef.current) s.emit('join:bot', selectedRef.current); };
    s.on('connect', join);

    s.on('bot:state', (state: BotLiveState) => {
      setActiveStates(prev => ({ ...prev, [state.profileId]: state }));
    });
    s.on('bot:log', (log: ConsoleLogMessage) => {
      setConsoleLogs(prev => ({ ...prev, [log.profileId]: [...(prev[log.profileId] || []), log].slice(-300) }));
    });
    s.on('bot:logs:init', (p: { profileId: string; logs: ConsoleLogMessage[] }) => {
      if (p?.profileId) setConsoleLogs(prev => ({ ...prev, [p.profileId]: p.logs || [] }));
    });
    s.on('bot:chat', (chat: ChatMessage) => {
      setChatMessages(prev => ({ ...prev, [chat.profileId]: [...(prev[chat.profileId] || []), chat].slice(-200) }));
    });
    s.on('bot:players', (p: { profileId: string; players: PlayerInfo[] }) => {
      if (p?.profileId) setOnlinePlayers(prev => ({ ...prev, [p.profileId]: p.players || [] }));
    });
    s.on('bot:console:cleared', (p: { profileId: string }) => {
      if (p?.profileId) setConsoleLogs(prev => ({ ...prev, [p.profileId]: [] }));
    });

    return () => {
      s.removeAllListeners();
      s.disconnect();
      if (socketRef.current === s) socketRef.current = null;
    };
  }, [currentUser?.uid, getToken]);

  // Join the selected bot's room (and leave the previous one).
  useEffect(() => {
    const s = socketRef.current;
    if (!s || !selectedProfileId) return;
    if (s.connected) s.emit('join:bot', selectedProfileId);
    return () => { s.emit('leave:bot', selectedProfileId); };
  }, [selectedProfileId, currentUser?.uid]);

  // ---- Profiles (server API; secrets never come back) -----------------------------------------
  const refreshProfiles = useCallback(async () => {
    if (!currentUser) return;
    try {
      const { res, data } = await json('/api/profiles', 'GET');
      if (!res.ok || !Array.isArray(data)) return;
      const list = (data as BotProfile[]).slice().sort(
        (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
      );
      setProfiles(list);
      setSelectedProfileId(prev => (prev && list.some(p => p.id === prev) ? prev : list[0]?.id ?? null));
    } catch { /* keep the previous list */ }
  }, [currentUser, json]);

  useEffect(() => {
    if (!currentUser) {
      setProfiles([]);
      setActiveStates({});
      setConsoleLogs({});
      setChatMessages({});
      setOnlinePlayers({});
      setSelectedProfileId(null);
      return;
    }
    void refreshProfiles();
    const t = setInterval(() => { void refreshProfiles(); }, 20_000);
    return () => clearInterval(t);
  }, [currentUser?.uid, refreshProfiles]);

  // ---- Features (server API: respects privacy / approval rules) -------------------------------
  const refreshFeatures = useCallback(async () => {
    if (!currentUser) return;
    try {
      const { res, data } = await json('/api/features', 'GET');
      if (res.ok && Array.isArray(data)) setFeatures(data);
    } catch { /* ignore */ }
  }, [currentUser, json]);

  useEffect(() => {
    if (!currentUser) { setFeatures([]); return; }
    void refreshFeatures();
    const t = setInterval(() => { void refreshFeatures(); }, 30_000);
    return () => clearInterval(t);
  }, [currentUser?.uid, refreshFeatures]);

  // ---- Availability stats (24h ribbon etc.) ------------------------------------------------------
  const refreshFleetStats = useCallback(async () => {
    if (!currentUser) return;
    try {
      const { res, data } = await json('/api/fleet/stats', 'GET');
      if (res.ok && data && typeof data === 'object') setFleetStats(data as Record<string, BotStatsSummary>);
    } catch { /* keep the previous numbers */ }
  }, [currentUser, json]);

  useEffect(() => {
    if (!currentUser) { setFleetStats({}); return; }
    void refreshFleetStats();
    const t = setInterval(() => { void refreshFleetStats(); }, 60_000);
    return () => clearInterval(t);
  }, [currentUser?.uid, refreshFleetStats]);

  // ---- Live status: MERGE, never replace (the socket carries the detailed state) --------------
  useEffect(() => {
    if (!currentUser) return;
    const poll = async () => {
      try {
        const res = await authFetch('/api/bots');
        if (!res.ok) return;
        const bots: Array<{ profileId: string; status: BotLiveState['status']; uptime: number }> = await res.json();
        setActiveStates(prev => {
          const next: Record<string, BotLiveState> = { ...prev };
          const seen = new Set<string>();
          for (const b of bots) {
            seen.add(b.profileId);
            const old = prev[b.profileId];
            next[b.profileId] = old
              ? { ...old, status: b.status, uptime: b.uptime }
              : { profileId: b.profileId, status: b.status, uptime: b.uptime, ping: 0, health: 20, maxHealth: 20, food: 20, coordinates: null, dimension: null };
          }
          for (const id of Object.keys(next)) {
            if (!seen.has(id) && next[id].status !== 'stopped') next[id] = { ...next[id], status: 'stopped', uptime: 0, msaCode: null };
          }
          return next;
        });
      } catch { /* ignore */ }
    };
    void poll();
    const t = setInterval(poll, 8000);
    return () => clearInterval(t);
  }, [currentUser?.uid, authFetch]);

  // ---- Mutations -------------------------------------------------------------------------------
  const createProfile: BotContextType['createProfile'] = async (data) => {
    if (!currentUser) throw new Error('Authentication required');
    const { res, data: out } = await json('/api/profiles', 'POST', data);
    if (!res.ok) throw new Error(out.error || 'Failed to create bot profile');
    setProfiles(prev => [...prev.filter(p => p.id !== out.id), out.profile]);
    setSelectedProfileId(out.id);
    return out.id as string;
  };

  const updateProfile: BotContextType['updateProfile'] = async (updated) => {
    if (!currentUser) throw new Error('Authentication required');
    const { res, data: out } = await json(`/api/profiles/${updated.id}`, 'PUT', updated);
    if (!res.ok) throw new Error(out.error || 'Failed to save bot profile');
    setProfiles(prev => prev.map(p => (p.id === updated.id ? out.profile : p)));
    return { restartRequired: !!out.restartRequired };
  };

  const duplicateProfile = async (id: string): Promise<string> => {
    const { res, data } = await json(`/api/profiles/${id}/duplicate`, 'POST', {});
    if (!res.ok) throw new Error(data.error || 'Failed to duplicate bot');
    setProfiles(prev => [...prev.filter(p => p.id !== data.id), data.profile]);
    return data.id as string;
  };

  const bulkAction: BotContextType['bulkAction'] = async (action, ids) => {
    try {
      const { res, data } = await json('/api/bots/bulk', 'POST', { action, ids });
      if (!res.ok) return { success: false, message: data.error || 'Request failed', results: [] };
      void refreshAccount();
      return { success: true, message: 'OK', results: data.results || [] };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Request failed', results: [] };
    }
  };

  const deleteProfile = async (id: string): Promise<void> => {
    if (!currentUser) throw new Error('Authentication required');
    const { res, data } = await json(`/api/profiles/${id}`, 'DELETE');
    if (!res.ok) throw new Error(data.error || 'Failed to delete bot profile');
    setProfiles(prev => {
      const rest = prev.filter(p => p.id !== id);
      setSelectedProfileId(sel => (sel === id ? rest[0]?.id ?? null : sel));
      return rest;
    });
    setActiveStates(prev => { const n = { ...prev }; delete n[id]; return n; });
  };

  const call = async (url: string, method: string, body: unknown, fallback: string, after?: () => void): Promise<Result> => {
    try {
      const { res, data } = await json(url, method, body);
      if (!res.ok) return { success: false, message: data.error || fallback };
      after?.();
      return { success: true, message: data.message || 'OK' };
    } catch (err: any) {
      return { success: false, message: err?.message || fallback };
    }
  };

  const startBot = (profile: BotProfile) => call('/api/bots/start', 'POST', { profileId: profile.id }, 'Failed to start bot', refreshAccount);
  const stopBot = (profileId: string) => call('/api/bots/stop', 'POST', { profileId }, 'Failed to stop bot', refreshAccount);
  const restartBot = (profile: BotProfile) => call('/api/bots/restart', 'POST', { profileId: profile.id }, 'Failed to restart bot');
  const sendChat = (profileId: string, message: string) => call(`/api/bots/${profileId}/chat`, 'POST', { message }, 'Failed to send chat');
  const sendLoginNow = (profileId: string) => call(`/api/bots/${profileId}/login-now`, 'POST', {}, 'Failed to send login command');
  const sendMovement = (profileId: string, control: string, state: boolean) =>
    call(`/api/bots/${profileId}/movement`, 'POST', { control, state }, 'Movement failed');
  const stopMovement = (profileId: string) => call(`/api/bots/${profileId}/movement`, 'POST', { stop: true }, 'Halt failed');
  const syncPackets = (profileId: string) => call(`/api/bots/${profileId}/sync-packets`, 'POST', {}, 'Failed to sync packets');

  const clearConsole = async (profileId: string): Promise<void> => {
    try {
      await json(`/api/bots/${profileId}/logs/clear`, 'POST', {});
      setConsoleLogs(prev => ({ ...prev, [profileId]: [] }));
    } catch { /* ignore */ }
  };

  const getInventory = async (profileId: string): Promise<InventoryItem[]> => {
    try {
      const { res, data } = await json(`/api/bots/${profileId}/inventory`, 'GET');
      return res.ok && Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };

  /** Persisted server-side (survives restarts) and applied to the running bot. */
  const updateBotAutomation: BotContextType['updateBotAutomation'] = async (profileId, automations) => {
    setProfiles(prev => prev.map(p => (p.id === profileId ? { ...p, ...automations } : p)));
    try {
      const { res, data } = await json(`/api/bots/${profileId}/automation`, 'POST', automations);
      if (!res.ok) {
        void refreshProfiles(); // roll back the optimistic change
        return { success: false, message: data.error || 'Failed to update automation' };
      }
      return { success: true, message: data.message };
    } catch (e: any) {
      return { success: false, message: e?.message };
    }
  };

  const activeBotsCount = Object.values(activeStates).filter(s => ACTIVE.has(s.status)).length;

  return (
    <BotContext.Provider
      value={{
        profiles, activeStates, selectedProfileId, setSelectedProfileId,
        createProfile, updateProfile, deleteProfile,
        startBot, stopBot, restartBot, sendChat, sendLoginNow, sendMovement, stopMovement,
        clearConsole, getInventory, updateBotAutomation, syncPackets,
        refreshProfiles, refreshFeatures, fleetStats, refreshFleetStats, duplicateProfile, bulkAction,
        consoleLogs, chatMessages, onlinePlayers, features, activeBotsCount,
      }}
    >
      {children}
    </BotContext.Provider>
  );
}

export function useBot() {
  const ctx = useContext(BotContext);
  if (!ctx) throw new Error('useBot must be used inside BotProvider');
  return ctx;
}

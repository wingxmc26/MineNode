import React, { createContext, useCallback, useContext, useState } from 'react';

/** Something one part of the UI asks another part to do after navigating (for example: command palette -> dashboard). */
export type PendingAction =
  | { type: 'new-bot' }
  | { type: 'open-bot'; id: string; tab?: 'overview' | 'settings' | 'schedule' | 'alerts' };

interface UIContextType {
  supportOpen: boolean;
  supportPrefill: { type?: 'bot_limit' | 'feature_limit' | 'general' } | null;
  openSupport: (prefill?: { type?: 'bot_limit' | 'feature_limit' | 'general' }) => void;
  closeSupport: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  pendingAction: PendingAction | null;
  requestAction: (a: PendingAction) => void;
  consumeAction: () => PendingAction | null;
}

const UIContext = createContext<UIContextType | null>(null);

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportPrefill, setSupportPrefill] = useState<UIContextType['supportPrefill']>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingAction, setPending] = useState<PendingAction | null>(null);
  const pendingRef = React.useRef<PendingAction | null>(null);

  const openSupport = useCallback((prefill?: { type?: 'bot_limit' | 'feature_limit' | 'general' }) => {
    setSupportPrefill(prefill ?? null);
    setSupportOpen(true);
  }, []);
  const closeSupport = useCallback(() => setSupportOpen(false), []);
  const requestAction = useCallback((a: PendingAction) => { pendingRef.current = a; setPending(a); }, []);
  const consumeAction = useCallback(() => {
    const a = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    return a;
  }, []);

  return (
    <UIContext.Provider value={{ supportOpen, supportPrefill, openSupport, closeSupport, paletteOpen, setPaletteOpen, pendingAction, requestAction, consumeAction }}>
      {children}
    </UIContext.Provider>
  );
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside UIProvider');
  return ctx;
}

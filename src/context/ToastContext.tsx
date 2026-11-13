import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

type Tone = 'success' | 'error' | 'info' | 'warning';
interface ToastInput { title: string; description?: string; tone?: Tone; action?: { label: string; onClick: () => void } }
interface ToastItem extends ToastInput { id: number; tone: Tone }

interface ToastApi {
  toast: (t: ToastInput) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const ICON: Record<Tone, React.ReactNode> = {
  success: <CheckCircle2 className="h-5 w-5 text-go" />,
  error: <XCircle className="h-5 w-5 text-stop" />,
  warning: <AlertTriangle className="h-5 w-5 text-warn" />,
  info: <Info className="h-5 w-5 text-info" />,
};

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(item.tone === 'error' ? 8000 : 4500);
  const startedAt = useRef(Date.now());

  useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    const t = setTimeout(() => onDismiss(item.id), remaining.current);
    return () => {
      clearTimeout(t);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [paused, item.id, onDismiss]);

  return (
    <div
      role={item.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex w-full animate-toast-in items-start gap-3 rounded-xl border border-edge-2 bg-surface-2 p-3.5 pr-2.5 shadow-xl shadow-black/40 sm:w-[380px]"
    >
      <span className="mt-0.5 shrink-0">{ICON[item.tone]}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-ink">{item.title}</div>
        {item.description && <div className="mt-0.5 break-words text-[13px] leading-snug text-ink-2">{item.description}</div>}
        {item.action && (
          <button type="button" className="mt-2 text-[13px] font-semibold text-go hover:underline" onClick={() => { item.action!.onClick(); onDismiss(item.id); }}>
            {item.action.label}
          </button>
        )}
      </div>
      <button type="button" aria-label="Dismiss" className="btn btn-ghost btn-icon btn-sm shrink-0" onClick={() => onDismiss(item.id)}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((prev) => prev.filter((t) => t.id !== id)), []);
  const toast = useCallback((t: ToastInput) => {
    const id = nextId.current++;
    setItems((prev) => [...prev.slice(-3), { ...t, id, tone: t.tone ?? 'info' }]);
  }, []);

  const api: ToastApi = {
    toast,
    success: (title, description) => toast({ title, description, tone: 'success' }),
    error: (title, description) => toast({ title, description, tone: 'error' }),
    info: (title, description) => toast({ title, description, tone: 'info' }),
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 bottom-20 z-[60] flex flex-col items-stretch gap-2 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:items-end md:bottom-5" aria-live="polite">
        {items.map((t) => <ToastCard key={t.id} item={t} onDismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

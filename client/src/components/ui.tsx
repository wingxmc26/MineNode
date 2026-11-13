import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { BotStatus } from '../lib/types';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

// ---------- Icons (inline, stroke-based) ----------
const paths: Record<string, string> = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  bot: 'M12 3v3M8 21h8M5 8h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9 13h.01M15 13h.01',
  store: 'M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6',
  life: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5.6 5.6l3.5 3.5M14.9 14.9l3.5 3.5M18.4 5.6l-3.5 3.5M9.1 14.9l-3.5 3.5',
  card: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  x: 'M6 6l12 12M18 6L6 18',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9zM13.7 21a2 2 0 0 1-3.4 0',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 4l13 8-13 8z',
  stop: 'M6 6h12v12H6z',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  check: 'M5 12l5 5 9-10',
  chevron: 'M6 9l6 6 6-6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
  mega: 'M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1zM17 8a5 5 0 0 1 0 8',
  tag: 'M20 12l-8 8-9-9V3h8zM7.5 7.5h.01',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
};
export function Icon({ name, className = 'h-5 w-5' }: { name: keyof typeof paths | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={paths[name] ?? paths.box} />
    </svg>
  );
}

export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 font-extrabold tracking-tight', className)}>
      <img src="/favicon.svg" alt="" className="h-8 w-8" />
      <span>Mine<span className="text-gradient">Node</span></span>
    </span>
  );
}

// ---------- Basic building blocks ----------
export function Button({ variant = 'default', size, loading, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger'; size?: 'sm'; loading?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || loading} className={cx('btn', variant === 'primary' && 'btn-primary', variant === 'danger' && 'btn-danger', size === 'sm' && 'btn-sm', className)}>
      {loading && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
}

export const Spinner = ({ className = 'h-5 w-5' }: { className?: string }) => (
  <svg className={cx('animate-spin', className)} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
);

export const Card = ({ className, children, hover }: { className?: string; children: ReactNode; hover?: boolean }) => (
  <div className={cx('glass p-4 sm:p-5', hover && 'glass-hover', className)}>{children}</div>
);

export const Skeleton = ({ className = 'h-5 w-full' }: { className?: string }) => <div className={cx('skeleton', className)} />;

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 animate-fade-up">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon = 'box', title, text, action }: { icon?: string; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="glass flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400/20 to-emerald-400/20 text-cyan-300"><Icon name={icon} className="h-7 w-7" /></div>
      <h3 className="text-lg font-bold">{title}</h3>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-400">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="glass flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/15 text-rose-300"><Icon name="alert" className="h-6 w-6" /></div>
      <h3 className="font-bold">Something went wrong</h3>
      <p className="mt-1 max-w-md text-sm text-slate-400">{message}</p>
      {onRetry && <Button className="mt-4" onClick={onRetry}><Icon name="refresh" className="h-4 w-4" />Try again</Button>}
    </div>
  );
}

const statusStyle: Record<BotStatus, string> = {
  online: 'text-emerald-300 border-emerald-400/30 bg-emerald-400/10',
  connecting: 'text-amber-300 border-amber-400/30 bg-amber-400/10',
  reconnecting: 'text-amber-300 border-amber-400/30 bg-amber-400/10',
  offline: 'text-slate-300 border-white/10 bg-white/5',
  error: 'text-rose-300 border-rose-400/30 bg-rose-400/10',
};
export function StatusBadge({ status }: { status: BotStatus }) {
  const pulse = status === 'online' || status === 'connecting' || status === 'reconnecting';
  return (
    <span className={cx('badge capitalize', statusStyle[status])}>
      <span className={cx('h-1.5 w-1.5 rounded-full bg-current', pulse && 'animate-pulse')} />
      {status}
    </span>
  );
}

export const Badge = ({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'cyan' | 'green' | 'amber' | 'red' }) => (
  <span className={cx('badge', tone === 'cyan' && 'text-cyan-300 border-cyan-400/30 bg-cyan-400/10', tone === 'green' && 'text-emerald-300 border-emerald-400/30 bg-emerald-400/10', tone === 'amber' && 'text-amber-300 border-amber-400/30 bg-amber-400/10', tone === 'red' && 'text-rose-300 border-rose-400/30 bg-rose-400/10')}>{children}</span>
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div><label className="label">{label}</label>{children}{hint && <p className="hint">{hint}</p>}</div>;
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; description?: string; disabled?: boolean }) {
  return (
    <label className={cx('flex items-center justify-between gap-4', disabled ? 'opacity-50' : 'cursor-pointer')}>
      {(label || description) && <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span>{description && <span className="block text-xs text-slate-400">{description}</span>}</span>}
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative h-7 w-12 shrink-0 rounded-full border transition-colors', checked ? 'border-transparent bg-gradient-to-r from-cyan-400 to-emerald-400' : 'border-white/15 bg-white/10')}>
        <span className={cx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; icon?: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="glass inline-flex min-w-full gap-1 p-1 sm:min-w-0" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
            className={cx('flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-bold transition-colors', value === t.id ? 'bg-gradient-to-r from-cyan-400/20 to-emerald-400/20 text-white shadow-[inset_0_0_0_1px_rgba(34,211,238,.3)]' : 'text-slate-400 hover:text-white')}>
            {t.icon && <Icon name={t.icon} className="h-4 w-4" />}{t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, icon, tone = 'cyan' }: { label: string; value: ReactNode; sub?: string; icon?: string; tone?: 'cyan' | 'green' | 'amber' | 'red' }) {
  const tones = { cyan: 'from-cyan-400/25 text-cyan-300', green: 'from-emerald-400/25 text-emerald-300', amber: 'from-amber-400/25 text-amber-300', red: 'from-rose-400/25 text-rose-300' };
  return (
    <div className="glass p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</span>
        {icon && <span className={cx('grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br to-transparent', tones[tone])}><Icon name={icon} className="h-4 w-4" /></span>}
      </div>
      <div className="mt-2 text-2xl font-extrabold tabular-nums sm:text-3xl">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

export function BarChart({ data, height = 160 }: { data: { label: string; a: number; b?: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.a));
  const w = 100 / data.length;
  return (
    <div>
      <svg viewBox={`0 0 100 ${height / 4}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label="Bar chart">
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={(height / 4) * g} y2={(height / 4) * g} stroke="rgba(255,255,255,.06)" strokeWidth=".3" />)}
        {data.map((d, i) => {
          const h = (d.a / max) * (height / 4 - 2);
          const eh = ((d.b ?? 0) / max) * (height / 4 - 2);
          return (
            <g key={d.label}>
              <rect x={i * w + w * 0.2} y={height / 4 - h} width={w * 0.6} height={Math.max(h, d.a ? 0.6 : 0)} rx="1" fill="url(#bg)" />
              {d.b ? <rect x={i * w + w * 0.2} y={height / 4 - eh} width={w * 0.6} height={eh} rx="1" fill="#fb7185" fillOpacity=".85" /> : null}
            </g>
          );
        })}
        <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#10b981" stopOpacity=".55" /></linearGradient></defs>
      </svg>
      <div className="mt-2 flex justify-between text-[10px] font-semibold text-slate-500">
        {data.map((d, i) => <span key={d.label + i} className="flex-1 text-center">{d.label}</span>)}
      </div>
    </div>
  );
}

// ---------- Modal / Toast / Confirm ----------
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', h); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-md" onClick={onClose} />
      <div className={cx('glass glass-strong relative flex max-h-[92vh] w-full flex-col rounded-b-none animate-fade-up sm:rounded-b-[1.25rem] !bg-[#0a1a30]/95', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Close"><Icon name="x" className="h-5 w-5" /></button>
        </div>
        <div className="safe-b overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

type ToastKind = 'success' | 'error' | 'info';
const ToastCtx = createContext<{ push: (k: ToastKind, m: string) => void }>({ push: () => undefined });
export function useToast() {
  const { push } = useContext(ToastCtx);
  return { success: (m: string) => push('success', m), error: (m: string) => push('error', m), info: (m: string) => push('info', m) };
}

type ConfirmOpts = { title: string; message: string; confirmLabel?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; kind: ToastKind; msg: string }[]>([]);
  const idRef = useRef(0);
  const push = useCallback((kind: ToastKind, msg: string) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, kind, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);

  const [confirm, setConfirm] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirm({ ...o, resolve })), []);
  const close = (v: boolean) => { confirm?.resolve(v); setConfirm(null); };

  return (
    <ToastCtx.Provider value={{ push }}>
      <ConfirmCtx.Provider value={ask}>
        {children}
        <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3 sm:items-end sm:px-5" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={cx('glass pointer-events-auto flex w-full max-w-sm items-start gap-3 !bg-[#0a1a30]/95 px-4 py-3 text-sm font-semibold animate-fade-up', t.kind === 'error' ? 'border-rose-400/40' : t.kind === 'success' ? 'border-emerald-400/40' : 'border-cyan-400/40')}>
              <Icon name={t.kind === 'error' ? 'alert' : 'check'} className={cx('mt-0.5 h-4 w-4 shrink-0', t.kind === 'error' ? 'text-rose-300' : 'text-emerald-300')} />
              <span className="min-w-0 break-words">{t.msg}</span>
            </div>
          ))}
        </div>
        <Modal open={!!confirm} onClose={() => close(false)} title={confirm?.title ?? ''}>
          <p className="text-sm text-slate-300">{confirm?.message}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => close(false)}>Cancel</Button>
            <Button variant={confirm?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{confirm?.confirmLabel ?? 'Confirm'}</Button>
          </div>
        </Modal>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}

export function Dropdown({ trigger, children, align = 'right' }: { trigger: ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <div onClick={() => setOpen((o) => !o)}>{trigger}</div>
      {open && <div className={cx('glass absolute top-full z-40 mt-2 w-[min(20rem,calc(100vw-2rem))] !bg-[#0a1a30]/97 p-2 animate-fade-up', align === 'right' ? 'right-0' : 'left-0')}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

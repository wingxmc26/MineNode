import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Globe, ChevronsUpDown, LifeBuoy, LogOut, Puzzle, Search, Server, ShieldCheck, Terminal } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { useBot } from '../../context/BotContext.js';
import { useUI } from '../../context/UIContext.js';
import { BrandMark, Wordmark } from './BrandMark.js';
import { Banners } from './Banners.js';
import { CommandPalette } from './CommandPalette.js';
import { SupportModal } from './SupportModal.js';

interface Props {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  children: React.ReactNode;
}

interface NavItem { id: string; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }

const UNLIMITED_AT = 100;

/** Active bots against the account's limit. Colour only changes when the limit is actually close. */
export function SlotMeter({ compact = false }: { compact?: boolean }) {
  const { account } = useAuth();
  const { activeBotsCount } = useBot();
  const { openSupport } = useUI();
  const limit = account?.botLimit ?? 0;
  const unlimited = limit >= UNLIMITED_AT;
  const ratio = unlimited || limit <= 0 ? 0 : Math.min(1, activeBotsCount / limit);
  const full = !unlimited && limit > 0 && activeBotsCount >= limit;
  const bar = full ? 'bg-stop' : ratio >= 0.8 ? 'bg-warn' : 'bg-go';

  return (
    <div className={compact ? '' : 'rounded-xl border border-edge bg-ground/50 p-3'}>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-semibold text-ink-2">Running bots</span>
        <span className="tabular-nums text-ink">
          {activeBotsCount}
          <span className="text-ink-3"> / {unlimited ? 'no limit' : limit}</span>
        </span>
      </div>
      {!unlimited && (
        <div
          className="mt-2 flex h-1.5 gap-[2px]"
          role="meter"
          aria-label="Running bots"
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(activeBotsCount, limit)}
        >
          {Array.from({ length: Math.min(limit, 12) }, (_, i) => {
            const filled = limit <= 12 ? i < activeBotsCount : i / 12 < ratio;
            return <span key={i} className={`h-full flex-1 rounded-[2px] ${filled ? bar : 'bg-edge-2'}`} />;
          })}
        </div>
      )}
      {!compact && (
        <button type="button" onClick={() => openSupport({ type: 'bot_limit' })} className="mt-2.5 text-[13px] font-semibold text-info hover:underline">
          {full ? 'Limit reached. Request more' : 'Request more slots'}
        </button>
      )}
    </div>
  );
}

function AccountMenu() {
  const { account, currentUser, logout, isAdmin } = useAuth();
  const { openSupport } = useUI();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const name = account?.displayName || currentUser?.displayName || account?.email || 'Account';
  const email = account?.email || currentUser?.email || '';
  const initial = (name.trim()[0] || '?').toUpperCase();

  return (
    <div ref={ref} className="relative">
      {open && (
        <div role="menu" className="absolute bottom-full left-0 right-0 z-30 mb-2 animate-pop-in overflow-hidden rounded-xl border border-edge-2 bg-surface-2 p-1 shadow-xl shadow-black/40">
          <button role="menuitem" type="button" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface-3 hover:text-ink" onClick={() => { setOpen(false); openSupport(); }}>
            <LifeBuoy className="h-4 w-4" /> Contact support
          </button>
          <button role="menuitem" type="button" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface-3 hover:text-ink" onClick={() => { setOpen(false); void logout(); }}>
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 rounded-xl border border-transparent px-2 py-2 text-left hover:border-edge hover:bg-surface-2"
      >
        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-sm font-bold text-ink">{initial}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink">{name}</span>
          <span className="block truncate text-[12px] text-ink-3">{isAdmin ? 'Administrator' : email}</span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-ink-3" />
      </button>
    </div>
  );
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

/** Signed-in chrome: sidebar on wide screens, top bar + bottom tabs on phones, banners above the page. */
export function AppShell({ currentTab, setCurrentTab, children }: Props) {
  const { isAdmin } = useAuth();
  const { activeBotsCount } = useBot();
  const { setPaletteOpen, openSupport } = useUI();

  // Ctrl/Cmd+K from anywhere in the signed-in app.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPaletteOpen]);

  const items: NavItem[] = [
    { id: 'landing', label: 'Website', icon: Globe },
    { id: 'dashboard', label: 'Bots', icon: Server },
    { id: 'control-panel', label: 'Console', icon: Terminal, badge: activeBotsCount || undefined },
    { id: 'features', label: 'Features', icon: Puzzle },
    ...(isAdmin ? [{ id: 'admin', label: 'Admin', icon: ShieldCheck }] : []),
    { id: 'docs', label: 'Docs', icon: BookOpen },
  ];

  return (
    <div className="min-h-screen bg-ground text-ink lg:pl-[248px]">
      {/* Sidebar (wide screens) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-edge bg-surface lg:flex" aria-label="Main">
        <div className="flex h-16 items-center gap-3 px-5">
          <BrandMark />
          <Wordmark />
        </div>
        <nav className="flex-1 space-y-1 px-3 py-2">
          {items.map((item) => {
            const active = currentTab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setCurrentTab(item.id)}
                className={`group relative flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-semibold transition-colors ${active ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
              >
                {active && <span aria-hidden="true" className="absolute -left-3 top-2 h-6 w-[3px] rounded-r-full bg-go" />}
                <Icon className={`h-[18px] w-[18px] ${active ? 'text-go' : ''}`} />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge ? <span className="rounded-full bg-go/15 px-2 py-0.5 text-[12px] font-bold tabular-nums text-go" aria-label={`${item.badge} running`}>{item.badge}</span> : null}
              </button>
            );
          })}
        </nav>
        <div className="space-y-3 border-t border-edge p-3">
          <SlotMeter />
          <AccountMenu />
        </div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-edge bg-ground/85 px-4 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-2.5 lg:hidden">
          <BrandMark size={26} />
          <Wordmark />
        </div>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="ml-auto flex h-9 items-center gap-2.5 rounded-[10px] border border-edge bg-surface px-3 text-[13px] text-ink-3 hover:border-edge-2 hover:text-ink-2 lg:ml-0 lg:w-80"
          aria-label="Search bots, pages and actions"
        >
          <Search className="h-4 w-4" />
          <span className="hidden flex-1 text-left lg:block">Search bots and actions</span>
          <span className="kbd hidden lg:inline-flex">{isMac ? '⌘' : 'Ctrl'} K</span>
        </button>
        <button type="button" onClick={() => openSupport()} className="btn btn-ghost btn-sm lg:ml-auto" aria-label="Ask the administrators">
          <LifeBuoy className="h-4 w-4" />
          <span className="hidden sm:inline">Support</span>
        </button>
      </header>

      <div className="px-4 pt-4 sm:px-6"><Banners /></div>

      <main className="pb-24 lg:pb-10">{children}</main>

      {/* Bottom tabs (phones and tablets) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-stretch border-t border-edge bg-surface/95 px-1 backdrop-blur-md lg:hidden" aria-label="Main">
        {items.map((item) => {
          const active = currentTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setCurrentTab(item.id)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-1 text-[12px] font-semibold ${active ? 'text-go' : 'text-ink-3'}`}
            >
              <span className="relative">
                <Icon className="h-5 w-5" />
                {item.badge ? <span className="absolute -right-2.5 -top-1.5 min-w-[1.1rem] rounded-full bg-go px-1 text-center text-[11px] font-bold leading-[1.1rem] text-[#04140d]" aria-label={`${item.badge} running`}>{item.badge}</span> : null}
              </span>
              {item.label}
            </button>
          );
        })}
      </nav>

      <CommandPalette setCurrentTab={setCurrentTab} />
      <SupportModal />
    </div>
  );
}

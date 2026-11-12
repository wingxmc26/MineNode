import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CornerDownLeft, LifeBuoy, LogOut, Play, Plus, Puzzle, Search, Server, ShieldCheck, Square, Terminal } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { useBot } from '../../context/BotContext.js';
import { useUI } from '../../context/UIContext.js';
import { useToast } from '../../context/ToastContext.js';
import { PixelAvatar } from '../ui/PixelAvatar.js';
import { statusMeta } from '../ui/Status.js';

interface Command {
  id: string;
  group: 'Go to' | 'Actions' | 'Bots';
  label: string;
  hint?: string;
  icon: React.ReactNode;
  keywords?: string;
  run: () => void;
}

const matches = (query: string, c: Command) => {
  const hay = `${c.label} ${c.hint ?? ''} ${c.keywords ?? ''}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
};

/** Ctrl/Cmd+K: jump to a page, open or start a bot, or ask for help without touching the mouse. */
export function CommandPalette({ setCurrentTab }: { setCurrentTab: (tab: string) => void }) {
  const { paletteOpen, setPaletteOpen, requestAction, openSupport } = useUI();
  const { isAdmin, logout } = useAuth();
  const { profiles, activeStates, startBot, stopBot, setSelectedProfileId } = useBot();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const close = () => setPaletteOpen(false);

  const commands = useMemo<Command[]>(() => {
    const go = (tab: string) => () => { setCurrentTab(tab); };
    const list: Command[] = [
      { id: 'go-bots', group: 'Go to', label: 'Bots', icon: <Server className="h-4 w-4" />, keywords: 'dashboard servers fleet', run: go('dashboard') },
      { id: 'go-console', group: 'Go to', label: 'Console', icon: <Terminal className="h-4 w-4" />, keywords: 'control panel chat', run: go('control-panel') },
      { id: 'go-features', group: 'Go to', label: 'Features', icon: <Puzzle className="h-4 w-4" />, keywords: 'plugins scripts', run: go('features') },
      ...(isAdmin ? [{ id: 'go-admin', group: 'Go to' as const, label: 'Admin', icon: <ShieldCheck className="h-4 w-4" />, keywords: 'users moderation settings', run: go('admin') }] : []),
      { id: 'go-docs', group: 'Go to', label: 'Documentation', icon: <BookOpen className="h-4 w-4" />, keywords: 'help guide', run: go('docs') },
      { id: 'new-bot', group: 'Actions', label: 'New bot', icon: <Plus className="h-4 w-4" />, keywords: 'create add', run: () => { requestAction({ type: 'new-bot' }); setCurrentTab('dashboard'); } },
      { id: 'support', group: 'Actions', label: 'Ask the administrators', icon: <LifeBuoy className="h-4 w-4" />, keywords: 'support help limit contact email', run: () => openSupport() },
      { id: 'logout', group: 'Actions', label: 'Sign out', icon: <LogOut className="h-4 w-4" />, run: () => { void logout(); } },
    ];
    for (const p of profiles) {
      const st = activeStates[p.id]?.status;
      const meta = statusMeta(st);
      const address = `${p.serverHost}:${p.serverPort || 25565}`;
      list.push({
        id: `open-${p.id}`, group: 'Bots', label: p.name, hint: `${meta.label} on ${address}`,
        icon: <PixelAvatar name={p.botUsername} size={20} />, keywords: `${p.botUsername} open settings`,
        run: () => { requestAction({ type: 'open-bot', id: p.id }); setCurrentTab('dashboard'); },
      });
      list.push({
        id: `console-${p.id}`, group: 'Bots', label: `Open console for ${p.name}`, icon: <Terminal className="h-4 w-4" />, keywords: p.botUsername,
        run: () => { setSelectedProfileId(p.id); setCurrentTab('control-panel'); },
      });
      list.push(meta.active
        ? { id: `stop-${p.id}`, group: 'Bots', label: `Stop ${p.name}`, icon: <Square className="h-4 w-4 text-stop" />, keywords: p.botUsername, run: async () => {
            const r = await stopBot(p.id); r.success ? toast.success(`Stopped ${p.name}`) : toast.error(`Could not stop ${p.name}`, r.message);
          } }
        : { id: `start-${p.id}`, group: 'Bots', label: `Start ${p.name}`, icon: <Play className="h-4 w-4 text-go" />, keywords: p.botUsername, run: async () => {
            const r = await startBot(p); r.success ? toast.success(`Starting ${p.name}`) : toast.error(`Could not start ${p.name}`, r.message);
          } });
    }
    return list;
  }, [profiles, activeStates, isAdmin, setCurrentTab, requestAction, openSupport, logout, startBot, stopBot, setSelectedProfileId, toast]);

  const results = useMemo(() => (query.trim() ? commands.filter((c) => matches(query, c)) : commands.filter((c) => c.group !== 'Bots' || c.id.startsWith('open-'))), [commands, query]);

  useEffect(() => { if (paletteOpen) { setQuery(''); setIndex(0); } }, [paletteOpen]);
  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => {
    if (!paletteOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, [paletteOpen]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!paletteOpen) return null;

  const run = (c?: Command) => { if (!c) return; close(); c.run(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(results[index]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); }
  };

  let lastGroup = '';
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-3 pt-[12vh]" onKeyDown={onKey}>
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={close} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="relative w-full max-w-xl animate-pop-in overflow-hidden rounded-2xl border border-edge-2 bg-surface shadow-2xl shadow-black/60">
        <div className="flex items-center gap-3 border-b border-edge px-4">
          <Search className="h-4 w-4 shrink-0 text-ink-3" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bots, pages and actions"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[index] ? `palette-${results[index].id}` : undefined}
            className="h-12 w-full bg-transparent text-sm text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <span className="kbd">Esc</span>
        </div>
        <ul id="palette-list" ref={listRef} role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-ink-3">Nothing matches “{query}”. Try a bot name, or “new bot”.</li>
          )}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <React.Fragment key={c.id}>
                {header && <li role="presentation" className="px-3 pb-1 pt-2.5 text-[12px] font-semibold text-ink-3">{header}</li>}
                <li
                  id={`palette-${c.id}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === index}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(c)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${i === index ? 'bg-surface-3 text-ink' : 'text-ink-2'}`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center text-ink-2">{c.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="hidden truncate text-[13px] text-ink-3 sm:block">{c.hint}</span>}
                  {i === index && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body
  );
}

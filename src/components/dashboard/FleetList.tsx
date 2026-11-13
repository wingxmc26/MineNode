import React from 'react';
import { LayoutGrid, List, Search, X } from 'lucide-react';
import type { BotConnectionStatus, BotLiveState, BotProfile, BotStatsSummary } from '../../types.js';
import { FleetRow, type RowActions } from './FleetRow.js';
import { arrangeFleet, type Filter, type SortKey, type ViewMode } from './fleet.js';

interface Props {
  profiles: BotProfile[];
  states: Record<string, BotLiveState>;
  stats: Record<string, BotStatsSummary>;
  busy: Record<string, boolean>;
  counts: { running: number; attention: number; stopped: number };
  query: string;
  setQuery: (q: string) => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  sort: SortKey;
  setSort: (s: SortKey) => void;
  view: ViewMode;
  setView: (v: ViewMode) => void;
  actions: RowActions;
}

/** Search, filter chips, sort and the bots themselves. */
export function FleetList({ profiles, states, stats, busy, counts, query, setQuery, filter, setFilter, sort, setSort, view, setView, actions }: Props) {
  const statusOf = (id: string): BotConnectionStatus | undefined => states[id]?.status;
  const shown = arrangeFleet(profiles, statusOf, stats, { query, filter, sort });

  const chips: Array<{ id: Filter; label: string; n: number }> = [
    { id: 'all', label: 'All', n: profiles.length },
    { id: 'running', label: 'Running', n: counts.running },
    { id: 'attention', label: 'Need attention', n: counts.attention },
    { id: 'stopped', label: 'Stopped', n: counts.stopped },
  ];

  return (
    <section aria-label="Your bots">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input
            className="input pl-9 pr-9"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or server"
            aria-label="Search bots"
          />
          {query && (
            <button type="button" className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Clear search" onClick={() => setQuery('')}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
          {chips.map((c) => (
            <button key={c.id} type="button" className="chip" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
              {c.label} <span className="tabular-nums text-ink-3">{c.n}</span>
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <label className="sr-only" htmlFor="fleet-sort">Sort bots</label>
          <select id="fleet-sort" className="select h-9 w-auto text-[13px]" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="status">Needs attention first</option>
            <option value="name">Name</option>
            <option value="availability">Least available first</option>
          </select>
          <div className="flex rounded-[10px] border border-edge p-0.5" role="group" aria-label="Layout">
            <button type="button" className={`btn btn-icon btn-sm ${view === 'list' ? 'btn-secondary' : 'btn-ghost'}`} aria-pressed={view === 'list'} aria-label="List layout" onClick={() => setView('list')}><List className="h-4 w-4" /></button>
            <button type="button" className={`btn btn-icon btn-sm ${view === 'grid' ? 'btn-secondary' : 'btn-ghost'}`} aria-pressed={view === 'grid'} aria-label="Grid layout" onClick={() => setView('grid')}><LayoutGrid className="h-4 w-4" /></button>
          </div>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="panel px-6 py-10 text-center">
          <p className="text-sm font-semibold text-ink">{query ? `No bots match “${query}”` : 'No bots in this group'}</p>
          <p className="mt-1 text-[13px] text-ink-3">Try a different name, or show every bot.</p>
          <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={() => { setQuery(''); setFilter('all'); }}>Show all bots</button>
        </div>
      ) : view === 'list' ? (
        <div className="panel overflow-hidden">
          {shown.map((p) => <FleetRow key={p.id} variant="row" profile={p} live={states[p.id]} stats={stats[p.id]} busy={!!busy[p.id]} actions={actions} />)}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {shown.map((p) => <FleetRow key={p.id} variant="card" profile={p} live={states[p.id]} stats={stats[p.id]} busy={!!busy[p.id]} actions={actions} />)}
        </div>
      )}
    </section>
  );
}

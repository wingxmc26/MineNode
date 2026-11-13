import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { useAsync, ago } from '../lib/hooks';
import { Badge, Button, cx, Dropdown, Icon, Logo } from './ui';

const nav = [
  { to: '/app', end: true, label: 'Dashboard', icon: 'home' },
  { to: '/app/bots', label: 'My Bots', icon: 'bot' },
  { to: '/app/marketplace', label: 'Marketplace', icon: 'store' },
  { to: '/app/support', label: 'Support', icon: 'life' },
  { to: '/app/plans', label: 'Plans', icon: 'card' },
  { to: '/app/settings', label: 'Settings', icon: 'cog' },
];

const adminNav = [
  { to: '/admin', end: true, label: 'Overview', icon: 'chart', perm: 'system.view' },
  { to: '/admin/users', label: 'Users', icon: 'users', perm: 'users.view' },
  { to: '/admin/bots', label: 'All bots', icon: 'bot', perm: 'bots.monitor' },
  { to: '/admin/features', label: 'Marketplace', icon: 'store', perm: 'features.manage' },
  { to: '/admin/plans', label: 'Plans', icon: 'card', perm: 'plans.manage' },
  { to: '/admin/announcements', label: 'Announcements', icon: 'mega', perm: 'announcements.manage' },
  { to: '/admin/tickets', label: 'Tickets', icon: 'life', perm: 'tickets.manage' },
  { to: '/admin/audit', label: 'Audit log', icon: 'list', perm: 'audit.view' },
  { to: '/admin/system', label: 'System', icon: 'server', perm: 'system.view' },
  { to: '/admin/config', label: 'Configuration', icon: 'cog', perm: 'config.manage' },
];

function NavList({ onNavigate, admin }: { onNavigate?: () => void; admin?: boolean }) {
  const { isStaff, can } = useAuth();
  if (admin) {
    return (
      <nav className="flex flex-col gap-1">
        {adminNav.filter((n) => can(n.perm)).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={onNavigate} className={({ isActive }) => cx('nav-link', isActive && 'active')}>
            <Icon name={n.icon} className="h-5 w-5" />{n.label}
          </NavLink>
        ))}
        <div className="my-2 border-t border-white/10" />
        <NavLink to="/app" onClick={onNavigate} className="nav-link"><Icon name="home" className="h-5 w-5" />Back to app</NavLink>
      </nav>
    );
  }
  return (
    <nav className="flex flex-col gap-1">
      {nav.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} onClick={onNavigate} className={({ isActive }) => cx('nav-link', isActive && 'active')}>
          <Icon name={n.icon} className="h-5 w-5" />{n.label}
        </NavLink>
      ))}
      {isStaff && (
        <>
          <div className="my-2 border-t border-white/10" />
          <NavLink to="/admin" onClick={onNavigate} className={({ isActive }) => cx('nav-link', isActive && 'active')}>
            <Icon name="shield" className="h-5 w-5" />Admin
          </NavLink>
        </>
      )}
    </nav>
  );
}

function Notifications() {
  const { data, reload } = useAsync(() => api<{ items: any[]; unread: number }>('/support/notifications'), []);
  const nav = useNavigate();
  useEffect(() => { const t = setInterval(() => reload(true), 60_000); return () => clearInterval(t); }, [reload]);
  const unread = data?.unread ?? 0;
  return (
    <Dropdown
      trigger={
        <button className="btn relative !min-h-10 !w-10 !p-0" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Icon name="bell" className="h-5 w-5" />
          {unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 px-1 text-[10px] font-extrabold text-slate-950">{unread}</span>}
        </button>
      }
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-sm font-extrabold">Notifications</span>
            {unread > 0 && <button className="text-xs font-bold text-cyan-300 hover:underline" onClick={async () => { await api('/me/notifications/read', { method: 'POST' }); reload(true); }}>Mark all read</button>}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {!data?.items.length && <p className="px-3 py-6 text-center text-sm text-slate-400">You're all caught up.</p>}
            {data?.items.map((n) => (
              <button key={n.id} onClick={() => { close(); if (n.type === 'ticket') nav('/app/support'); }} className="flex w-full gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/5">
                <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.unread ? 'bg-cyan-300' : 'bg-transparent')} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-bold">{n.title}{n.level === 'critical' && <Badge tone="red">Critical</Badge>}{n.level === 'warning' && <Badge tone="amber">Notice</Badge>}</span>
                  <span className="line-clamp-2 text-xs text-slate-400">{n.body}</span>
                  <span className="text-[10px] text-slate-500">{ago(n.at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Dropdown>
  );
}

function ProfileMenu() {
  const { profile, logout } = useAuth();
  const nav = useNavigate();
  const u = profile!.user;
  return (
    <Dropdown
      trigger={
        <button className="btn !min-h-10 gap-2 !px-2" aria-label="Account menu">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-emerald-400 text-xs font-extrabold text-slate-950">{u.displayName.slice(0, 1).toUpperCase()}</span>
          <span className="hidden max-w-[8rem] truncate sm:block">{u.displayName}</span>
          <Icon name="chevron" className="h-4 w-4 text-slate-400" />
        </button>
      }
    >
      {(close) => (
        <div>
          <div className="px-3 py-2.5">
            <div className="truncate text-sm font-extrabold">{u.displayName}</div>
            <div className="truncate text-xs text-slate-400">{u.email}</div>
            <div className="mt-2 flex gap-2"><Badge tone="cyan">{u.planName}</Badge>{u.role !== 'user' && <Badge tone="green" >{u.role}</Badge>}</div>
          </div>
          <div className="border-t border-white/10 pt-1">
            <button className="nav-link w-full" onClick={() => { close(); nav('/app/settings'); }}><Icon name="user" className="h-4 w-4" />Profile & settings</button>
            <button className="nav-link w-full" onClick={() => { close(); nav('/app/plans'); }}><Icon name="card" className="h-4 w-4" />Plans</button>
            <button className="nav-link w-full text-rose-300" onClick={async () => { close(); await logout(); nav('/'); }}><Icon name="logout" className="h-4 w-4" />Sign out</button>
          </div>
        </div>
      )}
    </Dropdown>
  );
}

export function AppLayout({ admin = false }: { admin?: boolean }) {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const { fbUser } = useAuth();

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="glass fixed inset-y-3 left-3 z-30 hidden w-64 flex-col p-4 lg:flex">
        <Link to="/" className="mb-6 px-2 text-xl"><Logo /></Link>
        <NavList admin={admin} />
        <div className="mt-auto rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-slate-400">
          Need help? Open a ticket from the <Link to="/app/support" className="font-bold text-cyan-300">Support</Link> page.
        </div>
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-md" onClick={() => setOpen(false)} />
          <aside className="glass absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col !rounded-l-none !bg-[#08162b]/95 p-4 animate-fade-up">
            <div className="mb-6 flex items-center justify-between px-2"><Logo className="text-xl" /><button aria-label="Close menu" onClick={() => setOpen(false)} className="rounded-lg p-1.5 hover:bg-white/10"><Icon name="x" /></button></div>
            <NavList admin={admin} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 px-3 pt-3 sm:px-5 lg:pr-5 lg:pl-2">
          <div className="glass flex items-center justify-between gap-3 !rounded-2xl px-3 py-2.5">
            <div className="flex items-center gap-2">
              <button className="btn !min-h-10 !w-10 !p-0 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
              <span className="text-sm font-bold text-slate-300">{admin ? 'Admin console' : 'Dashboard'}</span>
              {admin && <Badge tone="amber">Staff</Badge>}
            </div>
            <div className="flex items-center gap-2"><Notifications /><ProfileMenu /></div>
          </div>
        </header>

        {fbUser && !fbUser.emailVerified && !admin && (
          <div className="mx-3 mt-3 sm:mx-5 lg:ml-2">
            <div className="glass flex flex-wrap items-center justify-between gap-2 !border-amber-400/30 px-4 py-2.5 text-sm text-amber-200">
              <span>Please verify your email address. Check your inbox for the verification link.</span>
              <Link to="/app/settings" className="font-bold underline">Manage</Link>
            </div>
          </div>
        )}

        <main className="px-3 pb-24 pt-5 sm:px-5 lg:pl-2"><Outlet /></main>
      </div>
    </div>
  );
}

export { Button };

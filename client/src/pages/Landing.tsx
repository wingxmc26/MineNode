import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import type { Plan } from '../lib/types';
import { cx, Icon, Logo, Skeleton } from '../components/ui';

function Voxel() {
  // Original isometric voxel scene (generic blocks, no third-party artwork).
  const cube = (x: number, y: number, top: string, left: string, right: string, d = 0) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`} style={{ animation: `float ${5 + d}s ease-in-out ${d * 0.4}s infinite` }}>
      <polygon points="0,-30 52,0 0,30 -52,0" fill={top} />
      <polygon points="-52,0 0,30 0,90 -52,60" fill={left} />
      <polygon points="52,0 0,30 0,90 52,60" fill={right} />
      <polygon points="0,-30 52,0 0,30 -52,0" fill="none" stroke="rgba(255,255,255,.18)" />
    </g>
  );
  return (
    <svg viewBox="0 0 520 440" className="w-full max-w-[520px]" role="img" aria-label="Isometric blocks illustration">
      <defs>
        <radialGradient id="halo" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#22d3ee" stopOpacity=".35" /><stop offset="1" stopColor="#22d3ee" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="260" cy="220" r="210" fill="url(#halo)" />
      {cube(260, 300, '#34d399', '#0f766e', '#115e59', 0)}
      {cube(156, 240, '#2dd4bf', '#0e7490', '#155e75', 1)}
      {cube(364, 240, '#22d3ee', '#0e7490', '#164e63', 2)}
      {cube(260, 180, '#6ee7b7', '#0f766e', '#134e4a', 3)}
      {cube(260, 70, '#67e8f9', '#0891b2', '#0e7490', 1.5)}
      <g opacity=".9">
        <rect x="236" y="-10" width="48" height="48" rx="10" transform="translate(0 40)" fill="#06101f" stroke="#22d3ee" strokeOpacity=".6" />
        <circle cx="249" cy="75" r="4" fill="#34d399" /><circle cx="271" cy="75" r="4" fill="#34d399" />
        <rect x="249" y="87" width="22" height="4" rx="2" fill="#22d3ee" />
      </g>
    </svg>
  );
}

const features = [
  { icon: 'bot', title: 'Always-on bots', text: 'Run multiple Mineflayer bots 24/7 with automatic, configurable reconnect and kick cooldowns.', big: true },
  { icon: 'chart', title: 'Real telemetry', text: 'Health, food, ping, position, dimension, players and inventory — straight from live bot state, never faked.', big: true },
  { icon: 'bolt', title: 'Built-in automation', text: 'Auto Eat, Armor, Totem, Anti-AFK, Guard, Auto Fish and AuthMe login.' },
  { icon: 'store', title: 'Feature marketplace', text: 'Install sandboxed features, or create your own declarative ones.' },
  { icon: 'shield', title: 'Secure by design', text: 'Per-user data isolation and server-enforced roles.' },
  { icon: 'chat', title: 'Live console & chat', text: 'Watch logs and chat in real time and talk from your dashboard.' },
];
const steps = [
  { n: '01', icon: 'user', t: 'Create your account', d: 'Sign up with email and verify it in seconds.' },
  { n: '02', icon: 'server', t: 'Add a bot profile', d: 'Enter the server address, version (or auto-detect) and a username.' },
  { n: '03', icon: 'bolt', t: 'Turn on automation', d: 'Enable auto eat, anti-AFK, guard mode and any marketplace features.' },
  { n: '04', icon: 'play', t: 'Start and monitor', d: 'Launch it and watch live status, console and chat from any device.' },
];
const faqs = [
  { q: 'Which Minecraft servers are supported?', a: 'Java Edition servers. Leave the version on "auto" to detect it, or pick one explicitly. Bots join in offline-mode style with a username you choose, so the server must allow that.' },
  { q: 'Is it allowed to run bots on any server?', a: 'Only use bots on servers where you have permission. You are responsible for following each server’s rules. Hosts that point to private or internal network addresses are blocked.' },
  { q: 'Will my bots keep running if I close the browser?', a: 'Yes. Bots run on the server. They also resume automatically after a platform restart if they were running.' },
  { q: 'How do marketplace features stay safe?', a: 'Features are declarative: they pick from a fixed set of built-in behaviors and a validated config. They cannot run arbitrary code or reach the host.' },
  { q: 'How does billing work?', a: 'Online payments are not connected yet, so paid plans can’t be purchased at the moment. Plan limits are shown transparently on the pricing section.' },
];

export default function Landing() {
  const { fbUser } = useAuth();
  const [open, setOpen] = useState<number | null>(0);
  const plans = useAsync(() => api<{ plans: Plan[] }>('/plans'), []);

  return (
    <div className="overflow-x-hidden">
      <header className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
        <div className="glass mx-auto flex max-w-6xl items-center justify-between !rounded-2xl px-4 py-2.5">
          <Logo className="text-xl" />
          <nav className="hidden items-center gap-6 text-sm font-semibold text-slate-300 md:flex">
            <a href="#features" className="hover:text-white">Features</a><a href="#how" className="hover:text-white">How it works</a><a href="#pricing" className="hover:text-white">Pricing</a><a href="#faq" className="hover:text-white">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            {fbUser ? <Link to="/app" className="btn btn-primary btn-sm">Dashboard</Link> : <><Link to="/login" className="btn btn-sm">Sign in</Link><Link to="/register" className="btn btn-primary btn-sm hidden sm:inline-flex">Get started</Link></>}
          </div>
        </div>
      </header>

      {/* 1. Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-8 px-5 pb-16 pt-12 sm:px-6 md:grid-cols-2 md:pt-20">
        <div className="animate-fade-up">
          <span className="badge mb-5 text-cyan-300"><Icon name="bolt" className="h-3.5 w-3.5" />Minecraft bot hosting</span>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">Keep your bots online. <span className="text-gradient">Automatically.</span></h1>
          <p className="mt-5 max-w-lg text-base text-slate-300 sm:text-lg">MineNode hosts Mineflayer bots for you — with live telemetry, built-in automation and a sandboxed feature marketplace. No servers to manage.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={fbUser ? '/app' : '/register'} className="btn btn-primary !min-h-12 !px-6 text-base">Start for free</Link>
            <a href="#how" className="btn !min-h-12 !px-6 text-base">See how it works</a>
          </div>
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-400">
            {['Free plan available', 'Real-time console', 'Auto reconnect'].map((t) => <span key={t} className="flex items-center gap-1.5"><Icon name="check" className="h-4 w-4 text-emerald-300" />{t}</span>)}
          </div>
        </div>
        <div className="flex justify-center"><Voxel /></div>
      </section>

      {/* 2. Features */}
      <section id="features" className="mx-auto max-w-6xl px-5 py-16 sm:px-6">
        <div className="mb-10 max-w-xl"><h2 className="text-3xl font-extrabold sm:text-4xl">Everything a bot needs to <span className="text-gradient">stay alive</span></h2><p className="mt-3 text-slate-400">Powerful where it matters, honest everywhere else — every number you see comes from the real bot.</p></div>
        <div className="grid gap-4 md:grid-cols-4">
          {features.map((f) => (
            <div key={f.title} className={cx('glass glass-hover p-6', f.big ? 'md:col-span-2' : 'md:col-span-1 lg:col-span-1')}>
              <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-cyan-400/25 to-emerald-400/25 text-cyan-300"><Icon name={f.icon} /></div>
              <h3 className="text-lg font-extrabold">{f.title}</h3><p className="mt-1.5 text-sm text-slate-400">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3. How it works */}
      <section id="how" className="mx-auto max-w-6xl px-5 py-16 sm:px-6">
        <h2 className="mb-10 text-3xl font-extrabold sm:text-4xl">Up and running in <span className="text-gradient">four steps</span></h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <div key={s.n} className="glass glass-hover relative p-6">
              <span className="absolute right-5 top-4 text-4xl font-extrabold text-white/[0.07]">{s.n}</span>
              <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-emerald-400/25 to-cyan-400/25 text-emerald-300"><Icon name={s.icon} /></div>
              <h3 className="font-extrabold">{s.t}</h3><p className="mt-1.5 text-sm text-slate-400">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Pricing */}
      <section id="pricing" className="mx-auto max-w-6xl px-5 py-16 sm:px-6">
        <div className="mb-10 text-center"><h2 className="text-3xl font-extrabold sm:text-4xl">Simple, transparent <span className="text-gradient">plans</span></h2><p className="mt-3 text-slate-400">Start free. Paid plans are shown for reference — online checkout isn't connected yet.</p></div>
        {plans.loading ? <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div> : plans.error ? <p className="text-center text-sm text-slate-400">Pricing is unavailable right now.</p> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans.data!.plans.map((p) => (
                <div key={p.id} className={cx('glass flex flex-col p-6', p.highlighted && '!border-cyan-400/40 shadow-glow')}>
                  {p.highlighted && <span className="badge mb-3 w-fit text-cyan-300">Most popular</span>}
                  <h3 className="text-xl font-extrabold">{p.name}</h3>
                  <div className="mt-2 text-3xl font-extrabold">{p.priceMonthly === null ? 'Custom' : p.priceMonthly === 0 ? 'Free' : <>${p.priceMonthly}<span className="text-sm font-semibold text-slate-400">/mo</span></>}</div>
                  <p className="mt-1 text-sm text-slate-400">{p.description}</p>
                  <ul className="my-5 flex-1 space-y-2 text-sm">{p.features.map((f) => <li key={f} className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />{f}</li>)}</ul>
                  <Link to={fbUser ? '/app/plans' : '/register'} className={cx('btn w-full', p.highlighted && 'btn-primary')}>{p.priceMonthly === 0 ? 'Get started' : p.priceMonthly === null ? 'Contact us' : 'View plan'}</Link>
                </div>
              ))}
            </div>
            <div className="glass mt-6 table-wrap">
              <table className="tbl">
                <thead><tr><th>Limits</th>{plans.data!.plans.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
                <tbody>
                  {([['Bot profiles', 'maxBots'], ['Running at once', 'maxRunningBots'], ['Installed features', 'maxInstalledFeatures'], ['Custom features', 'maxCustomFeatures']] as const).map(([l, k]) => (
                    <tr key={k}><td className="font-bold">{l}</td>{plans.data!.plans.map((p) => <td key={p.id}>{p.limits[k]}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 5. FAQ */}
      <section id="faq" className="mx-auto max-w-3xl px-5 py-16 sm:px-6">
        <h2 className="mb-8 text-center text-3xl font-extrabold sm:text-4xl">Questions, <span className="text-gradient">answered</span></h2>
        <div className="space-y-3">
          {faqs.map((f, i) => (
            <div key={f.q} className="glass overflow-hidden">
              <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-bold" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                {f.q}<Icon name="chevron" className={cx('h-5 w-5 shrink-0 text-cyan-300 transition-transform', open === i && 'rotate-180')} />
              </button>
              <div className={cx('grid transition-all duration-300', open === i ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}><div className="overflow-hidden"><p className="px-5 pb-5 text-sm text-slate-400">{f.a}</p></div></div>
            </div>
          ))}
        </div>
      </section>

      {/* 6. Footer */}
      <footer className="mt-10 border-t border-white/10 bg-black/20">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:px-6 md:grid-cols-4">
          <div className="md:col-span-1"><Logo className="text-xl" /><p className="mt-3 text-sm text-slate-400">Minecraft bot hosting with live telemetry and automation.</p></div>
          <div><h4 className="mb-3 text-sm font-extrabold">Product</h4><ul className="space-y-2 text-sm text-slate-400"><li><a href="#features" className="hover:text-white">Features</a></li><li><a href="#pricing" className="hover:text-white">Pricing</a></li><li><a href="#how" className="hover:text-white">How it works</a></li></ul></div>
          <div><h4 className="mb-3 text-sm font-extrabold">Account</h4><ul className="space-y-2 text-sm text-slate-400"><li><Link to="/login" className="hover:text-white">Sign in</Link></li><li><Link to="/register" className="hover:text-white">Create account</Link></li><li><Link to="/forgot-password" className="hover:text-white">Reset password</Link></li></ul></div>
          <div><h4 className="mb-3 text-sm font-extrabold">Resources</h4><ul className="space-y-2 text-sm text-slate-400"><li><a href="#faq" className="hover:text-white">FAQ</a></li><li><Link to="/app/support" className="hover:text-white">Support</Link></li></ul></div>
        </div>
        <div className="border-t border-white/10 py-5 text-center text-xs text-slate-500">© {new Date().getFullYear()} MineNode. Not affiliated with Mojang or Microsoft.</div>
      </footer>
    </div>
  );
}

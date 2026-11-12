import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.js';
import {
  ArrowRight, Bot, Terminal, ShieldCheck, Zap, Cpu, Server, Layers,
  Activity, Clock3, Workflow, Check, ChevronDown, Menu, X, Gauge,
} from 'lucide-react';

interface LandingPageProps { setCurrentTab: (tab: string) => void }

const features = [
  { icon: Terminal, title: 'Live console & chat', text: 'Follow runtime output, read in-game chat and send commands through a real-time control channel.' },
  { icon: Activity, title: 'Fleet at a glance', text: 'See connection state, recent activity and bot health without jumping between screens.' },
  { icon: Layers, title: 'Inventory & movement', text: 'Inspect live inventory data and control movement with the in-browser control panel.' },
  { icon: Workflow, title: 'Custom feature packages', text: 'Upload modular ZIP features with isolated execution and permission-aware runtime controls.' },
  { icon: Clock3, title: 'Schedules & recovery', text: 'Configure schedules and reconnect behaviour for the bot profiles you manage.' },
  { icon: ShieldCheck, title: 'Account & admin controls', text: 'Role-aware access, server-enforced administration and account-level bot limits.' },
];
const faqs = [
  { q: 'Which Minecraft edition does MineNode support?', a: 'MineNode is built around the Mineflayer runtime for Minecraft Java Edition. Compatibility depends on the server version and the Mineflayer protocol support available to the project.' },
  { q: 'Can I control bots from my phone?', a: 'Yes. The interface adapts to phone, tablet and desktop layouts, including the bot list, console and control panel.' },
  { q: 'Can I use Microsoft accounts?', a: 'The project includes a Microsoft device-code authentication flow for profiles configured to use Microsoft authentication.' },
  { q: 'Are custom features executed directly in the main server process?', a: 'Custom feature packages use the project’s isolated feature runtime with permission checks and execution safeguards.' },
  { q: 'Where can I get help or request more bot slots?', a: 'Sign in and use the Support option in the app. You can contact the administrators and request a bot-limit review.' },
];

export function LandingPage({ setCurrentTab }: LandingPageProps) {
  const { currentUser } = useAuth();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const go = (tab: string) => { setCurrentTab(tab); setMobileOpen(false); };
  const scrollTo = (id: string) => { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); setMobileOpen(false); };

  return (
    <div className="mn-site">
      <header className="mn-public-nav">
        <div className="mn-nav-inner">
          <button className="mn-brand" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="MineNode home">
            <span className="mn-brand-mark"><Cpu size={19} /></span><span>Mine<span>Node</span></span>
          </button>
          <nav className="mn-desktop-links" aria-label="Main navigation">
            <button onClick={() => scrollTo('features')}>Features</button><button onClick={() => scrollTo('how-it-works')}>How it works</button><button onClick={() => scrollTo('pricing')}>Plans</button><button onClick={() => scrollTo('faq')}>FAQ</button>
          </nav>
          <div className="mn-nav-actions">
            <button className="mn-nav-login" onClick={() => go(currentUser ? 'dashboard' : 'login')}>{currentUser ? 'Dashboard' : 'Sign in'}</button>
            <button className="mn-button mn-button-small" onClick={() => go(currentUser ? 'dashboard' : 'register')}>{currentUser ? 'Open app' : 'Get started'} <ArrowRight size={15} /></button>
            <button className="mn-mobile-toggle" aria-label="Toggle menu" onClick={() => setMobileOpen(v => !v)}>{mobileOpen ? <X /> : <Menu />}</button>
          </div>
        </div>
        {mobileOpen && <nav className="mn-mobile-menu"><button onClick={() => scrollTo('features')}>Features</button><button onClick={() => scrollTo('how-it-works')}>How it works</button><button onClick={() => scrollTo('pricing')}>Plans</button><button onClick={() => scrollTo('faq')}>FAQ</button></nav>}
      </header>

      <main>
        <section className="mn-hero mn-container">
          <div className="mn-hero-copy">
            <div className="mn-eyebrow"><span className="mn-live-dot" /> MINECRAFT BOT CONTROL PLATFORM</div>
            <h1>Keep your Minecraft bots <span>in motion.</span></h1>
            <p className="mn-hero-lead">One clear control room to deploy, monitor and manage your Minecraft Java bots. Real runtime controls, live activity and powerful tools—right from your browser.</p>
            <div className="mn-hero-actions"><button className="mn-button" onClick={() => go(currentUser ? 'dashboard' : 'register')}>Launch your workspace <ArrowRight size={17} /></button><button className="mn-button mn-button-quiet" onClick={() => go('docs')}>Explore documentation</button></div>
            <div className="mn-trust-line"><span><Check size={14} /> Real Mineflayer runtime</span><span><Check size={14} /> Live control channel</span><span><Check size={14} /> Mobile-ready dashboard</span></div>
          </div>
          <div className="mn-hero-visual" aria-label="MineNode control panel preview">
            <div className="mn-orbit mn-orbit-one" /><div className="mn-orbit mn-orbit-two" />
            <div className="mn-preview-card">
              <div className="mn-preview-top"><div><span className="mn-window-dots">● ● ●</span><b>Fleet overview</b></div><span className="mn-preview-live"><i /> LIVE</span></div>
              <div className="mn-preview-greeting">Your workspace <span>↗</span></div>
              <div className="mn-preview-stats"><div><span>Active bots</span><strong>—</strong><small>Live fleet count</small></div><div><span>Fleet health</span><strong className="mn-gradient-text">Live</strong><small>Runtime status</small></div></div>
              <div className="mn-preview-bot"><span className="mn-bot-icon"><Bot size={18} /></span><div><b>Bot profiles</b><small>Manage connections and settings</small></div><span className="mn-preview-arrow">↗</span></div>
              <div className="mn-preview-console"><div><span className="mn-console-dot" /> Runtime console <small>STREAM</small></div><code><i>$</i> waiting for live events<span className="mn-cursor">_</span></code></div>
            </div>
            <div className="mn-float-chip mn-chip-top"><Zap size={15} /> Real-time controls</div><div className="mn-float-chip mn-chip-bottom"><ShieldCheck size={15} /> Permission-aware</div>
          </div>
        </section>

        <section className="mn-proof-strip"><div className="mn-container mn-proof-grid"><div><strong>01</strong><span>Configure a bot profile</span></div><div><strong>02</strong><span>Connect to your server</span></div><div><strong>03</strong><span>Monitor and control live</span></div><div className="mn-proof-note"><span className="mn-live-dot" /> Built around real runtime events</div></div></section>

        <section className="mn-section mn-container" id="features">
          <div className="mn-section-heading"><div className="mn-eyebrow">CONTROL WITHOUT THE CHAOS</div><h2>Everything you need to run your <span>bot fleet.</span></h2><p>Purpose-built tools for the moments that matter—from first connection to day-to-day operations.</p></div>
          <div className="mn-feature-grid">{features.map(({ icon: Icon, title, text }, i) => <article className={`mn-feature-card ${i === 0 ? 'mn-feature-highlight' : ''}`} key={title}><div className="mn-feature-icon"><Icon size={20} /></div><span className="mn-feature-index">0{i + 1}</span><h3>{title}</h3><p>{text}</p><div className="mn-feature-line" /></article>)}</div>
        </section>

        <section className="mn-section mn-how-section" id="how-it-works"><div className="mn-container"><div className="mn-section-heading"><div className="mn-eyebrow">A SIMPLE WORKFLOW</div><h2>From setup to <span>server-side.</span></h2><p>Get your bot configured and keep its activity visible from one workspace.</p></div><div className="mn-steps"><article><div className="mn-step-number">01</div><div className="mn-step-icon"><Server /></div><h3>Create a profile</h3><p>Enter the server connection details and choose the authentication method for your bot.</p></article><article><div className="mn-step-number">02</div><div className="mn-step-icon"><Zap /></div><h3>Connect your bot</h3><p>Start the profile and follow its connection state, authentication prompts and runtime output.</p></article><article><div className="mn-step-number">03</div><div className="mn-step-icon"><Gauge /></div><h3>Manage the session</h3><p>Use the console, movement controls, schedules and feature tools to manage the live session.</p></article></div></div></section>

        <section className="mn-section mn-container" id="pricing"><div className="mn-section-heading"><div className="mn-eyebrow">ACCESS & CAPACITY</div><h2>Clear controls. <span>No made-up tiers.</span></h2><p>Bot capacity and available access are managed by your MineNode account and platform administrators.</p></div><div className="mn-pricing-layout"><div className="mn-pricing-main"><div className="mn-pricing-label"><span className="mn-live-dot" /> ACCOUNT-BASED ACCESS</div><h3>Your workspace, your fleet.</h3><p>Sign in to see the bot slots assigned to your account. Need additional capacity? Send a request directly to the administrators from the dashboard.</p><button className="mn-button" onClick={() => go(currentUser ? 'dashboard' : 'register')}>{currentUser ? 'View your capacity' : 'Create an account'} <ArrowRight size={16} /></button></div><div className="mn-pricing-includes"><h4>Included platform capabilities</h4>{['Bot profile management','Live console and in-game chat','Inventory and movement controls','Schedules and reconnect settings','Custom feature packages','Account support and admin review'].map(x => <div key={x}><Check size={16} />{x}</div>)}</div></div></section>

        <section className="mn-section mn-faq-section" id="faq"><div className="mn-container mn-faq-layout"><div className="mn-section-heading"><div className="mn-eyebrow">GOOD TO KNOW</div><h2>Questions, <span>answered.</span></h2><p>Quick details about the platform and how its tools work.</p><button className="mn-text-link" onClick={() => go('docs')}>Read the documentation <ArrowRight size={15} /></button></div><div className="mn-faq-list">{faqs.map((faq, i) => <article className={`mn-faq-item ${openFaq === i ? 'is-open' : ''}`} key={faq.q}><button aria-expanded={openFaq === i} onClick={() => setOpenFaq(openFaq === i ? null : i)}><span>{faq.q}</span><ChevronDown size={18} /></button>{openFaq === i && <p>{faq.a}</p>}</article>)}</div></div></section>
      </main>

      <footer className="mn-footer"><div className="mn-container"><div className="mn-footer-top"><div className="mn-footer-brand"><div className="mn-brand"><span className="mn-brand-mark"><Cpu size={19} /></span><span>Mine<span>Node</span></span></div><p>A focused control room for Minecraft Java bot operations.</p></div><div className="mn-footer-col"><b>Platform</b><button onClick={() => scrollTo('features')}>Features</button><button onClick={() => scrollTo('how-it-works')}>How it works</button><button onClick={() => go('register')}>Get started</button></div><div className="mn-footer-col"><b>Resources</b><button onClick={() => go('docs')}>Documentation</button><button onClick={() => go('features')}>Feature library</button><button onClick={() => scrollTo('faq')}>FAQ</button></div><div className="mn-footer-col"><b>Workspace</b><button onClick={() => go('login')}>Sign in</button><button onClick={() => go('dashboard')}>Dashboard</button><button onClick={() => go('register')}>Create account</button></div></div><div className="mn-footer-bottom"><span>© {new Date().getFullYear()} MineNode. All rights reserved.</span><span>Built for Minecraft Java operators.</span></div></div></footer>
    </div>
  );
}

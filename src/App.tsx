import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { BotProvider } from './context/BotContext.js';
import { Navbar } from './components/Navbar.js';
import { LandingPage } from './pages/LandingPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { BotControlPanel } from './pages/BotControlPanel.js';
import { FeaturesPage } from './pages/FeaturesPage.js';
import { AdminDashboard } from './pages/AdminDashboard.js';
import { DocumentationPage } from './pages/DocumentationPage.js';
import { MobileBottomNav } from './components/MobileBottomNav.js';

const TABS = ['landing', 'login', 'register', 'dashboard', 'control-panel', 'features', 'admin', 'docs'] as const;
type Tab = (typeof TABS)[number];
const PUBLIC_TABS: Tab[] = ['landing', 'login', 'register', 'docs'];
const GUEST_ONLY: Tab[] = ['login', 'register'];

const readHash = (): Tab => {
  const h = window.location.hash.replace(/^#\/?/, '') as Tab;
  return (TABS as readonly string[]).includes(h) ? h : 'landing';
};

function MainApp() {
  const { currentUser, loading, account, isAdmin, resendVerification } = useAuth();
  const [requestedTab, setRequestedTab] = useState<Tab>(readHash);
  const [verifyNote, setVerifyNote] = useState<string | null>(null);

  // Hash routing: back/forward buttons and deep links work.
  useEffect(() => {
    const onHash = () => setRequestedTab(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const setCurrentTab = useCallback((tab: string) => {
    const t = ((TABS as readonly string[]).includes(tab) ? tab : 'landing') as Tab;
    if (window.location.hash !== `#/${t}`) window.location.hash = `/${t}`;
    setRequestedTab(t);
  }, []);

  // Route guards. Real authorization is always enforced by the server.
  let currentTab: Tab = requestedTab;
  if (!loading) {
    if (!currentUser && !PUBLIC_TABS.includes(currentTab)) currentTab = 'login';
    else if (currentUser && GUEST_ONLY.includes(currentTab)) currentTab = 'dashboard';
    else if (currentUser && account && currentTab === 'admin' && !isAdmin) currentTab = 'dashboard';
  }

  useEffect(() => {
    if (loading) return;
    // After sign-in from landing/login/register go to the dashboard; after sign-out leave protected pages.
    if (currentTab !== requestedTab) setCurrentTab(currentTab);
    else if (currentUser && requestedTab === 'landing' && !window.location.hash) setCurrentTab('dashboard');
  }, [loading, currentTab, requestedTab, currentUser, setCurrentTab]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0c0d0e] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs text-neutral-400">Loading MineNode...</span>
        </div>
      </div>
    );
  }

  const unverified = !!currentUser && !!account && account.emailVerified === false;

  return (
    <div className="min-h-screen bg-[#0c0d0e] text-neutral-100 flex flex-col font-sans max-w-full overflow-x-hidden">
      <Navbar currentTab={currentTab} setCurrentTab={setCurrentTab} />

      {unverified && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 text-amber-200 text-xs px-4 py-2 flex flex-wrap items-center justify-center gap-3">
          <span>{verifyNote || 'Please verify your email address. Check your inbox for the verification link.'}</span>
          <button
            className="underline hover:text-white cursor-pointer"
            onClick={async () => {
              try { await resendVerification(); setVerifyNote('Verification email sent.'); }
              catch { setVerifyNote('Could not send the email right now. Try again in a few minutes.'); }
            }}
          >
            Resend email
          </button>
        </div>
      )}

      <main className={`flex-1 max-w-full overflow-x-hidden ${currentUser ? 'pb-20 md:pb-6' : ''}`}>
        {currentTab === 'landing' && <LandingPage setCurrentTab={setCurrentTab} />}
        {currentTab === 'login' && <LoginPage setCurrentTab={setCurrentTab} />}
        {currentTab === 'register' && <RegisterPage setCurrentTab={setCurrentTab} />}
        {currentTab === 'dashboard' && <DashboardPage setCurrentTab={setCurrentTab} />}
        {currentTab === 'control-panel' && <BotControlPanel setCurrentTab={setCurrentTab} />}
        {currentTab === 'features' && <FeaturesPage setCurrentTab={setCurrentTab} />}
        {currentTab === 'admin' && <AdminDashboard />}
        {currentTab === 'docs' && <DocumentationPage />}
      </main>

      <MobileBottomNav currentTab={currentTab} setCurrentTab={setCurrentTab} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BotProvider>
        <MainApp />
      </BotProvider>
    </AuthProvider>
  );
}

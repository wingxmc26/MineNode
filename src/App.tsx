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
import { ToastProvider } from './context/ToastContext.js';
import { UIProvider } from './context/UIContext.js';
import { AppShell } from './components/shell/AppShell.js';

const TABS = ['landing', 'login', 'register', 'dashboard', 'control-panel', 'features', 'admin', 'docs'] as const;
type Tab = (typeof TABS)[number];
const PUBLIC_TABS: Tab[] = ['landing', 'login', 'register', 'docs'];
const GUEST_ONLY: Tab[] = ['login', 'register'];

const readHash = (): Tab => {
  const h = window.location.hash.replace(/^#\/?/, '') as Tab;
  return (TABS as readonly string[]).includes(h) ? h : 'landing';
};

function MainApp() {
  const { currentUser, loading, account, isAdmin } = useAuth();
  const [requestedTab, setRequestedTab] = useState<Tab>(readHash);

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
      <div className="flex min-h-screen items-center justify-center bg-ground" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-go border-t-transparent" />
          <span className="text-[13px] text-ink-3">Loading MineNode</span>
        </div>
      </div>
    );
  }

  const pages = (
    <>
      {currentTab === 'landing' && <LandingPage setCurrentTab={setCurrentTab} />}
      {currentTab === 'login' && <LoginPage setCurrentTab={setCurrentTab} />}
      {currentTab === 'register' && <RegisterPage setCurrentTab={setCurrentTab} />}
      {currentTab === 'dashboard' && <DashboardPage setCurrentTab={setCurrentTab} />}
      {currentTab === 'control-panel' && <BotControlPanel setCurrentTab={setCurrentTab} />}
      {currentTab === 'features' && <FeaturesPage setCurrentTab={setCurrentTab} />}
      {currentTab === 'admin' && <AdminDashboard />}
      {currentTab === 'docs' && <DocumentationPage />}
    </>
  );

  // Signed in: the app shell (sidebar, search, banners). Signed out: the public site with its own navbar.
  if (currentUser) {
    return (
      <AppShell currentTab={currentTab} setCurrentTab={setCurrentTab}>
        {pages}
      </AppShell>
    );
  }

  return (
    <div className="flex min-h-screen max-w-full flex-col overflow-x-hidden bg-ground font-sans text-ink">
      <Navbar currentTab={currentTab} setCurrentTab={setCurrentTab} />
      <main className="max-w-full flex-1 overflow-x-hidden">{pages}</main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <UIProvider>
          <BotProvider>
            <MainApp />
          </BotProvider>
        </UIProvider>
      </ToastProvider>
    </AuthProvider>
  );
}

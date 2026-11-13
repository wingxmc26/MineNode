import { Component, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { firebaseConfigured } from './firebase';
import { useAuth } from './lib/auth';
import { AppLayout } from './components/Layout';
import { Button, ErrorState, Icon, Logo, Skeleton } from './components/ui';
import Landing from './pages/Landing';
import { Login, Register, Forgot } from './pages/AuthPages';
import Dashboard from './pages/Dashboard';
import Bots from './pages/Bots';
import BotDetail from './pages/BotDetail';
import Marketplace from './pages/Marketplace';
import { Support, Plans, Settings } from './pages/Account';
import { AdminLayoutRoutes } from './pages/admin/Admin';

class Boundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    return <FullPage title="Unexpected error" text={this.state.err.message}><Button variant="primary" onClick={() => location.reload()}>Reload page</Button></FullPage>;
  }
}

export function FullPage({ title, text, children, code }: { title: string; text?: string; children?: ReactNode; code?: string }) {
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="glass max-w-md px-8 py-10 text-center animate-fade-up">
        <Logo className="mb-6 text-xl" />
        {code && <div className="text-gradient text-6xl font-extrabold">{code}</div>}
        <h1 className="mt-2 text-2xl font-extrabold">{title}</h1>
        {text && <p className="mt-2 text-sm text-slate-400">{text}</p>}
        <div className="mt-6 flex justify-center gap-2">{children}</div>
      </div>
    </div>
  );
}

function SetupNeeded() {
  return (
    <FullPage title="Firebase API key needed" text="Copy the Web API Key from Firebase Console › Project settings › General › Your apps › Web app, set it as VITE_FIREBASE_API_KEY in your .env (or Railway variables) and rebuild.">
      <a className="btn btn-primary" href="https://console.firebase.google.com/project/minenode-new/settings/general" target="_blank" rel="noreferrer">Open Firebase console</a>
    </FullPage>
  );
}

function RequireAuth({ children, staff }: { children: ReactNode; staff?: boolean }) {
  const { fbUser, profile, loading, error, refresh, isStaff } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="mx-auto max-w-3xl space-y-4 p-8"><Skeleton className="h-12" /><Skeleton className="h-40" /><Skeleton className="h-40" /></div>;
  if (!fbUser) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (error || !profile) return <FullPage title="Couldn't load your account" text={error ?? 'Please try again.'}><Button variant="primary" onClick={() => refresh()}>Retry</Button></FullPage>;
  if (profile.maintenance && !isStaff) return <FullPage title="Maintenance" text={profile.maintenance.message}><Button onClick={() => refresh()}><Icon name="refresh" className="h-4 w-4" />Check again</Button></FullPage>;
  if (staff && !isStaff) return <FullPage code="403" title="Access denied" text="You don't have access to the admin console."><Link className="btn btn-primary" to="/app">Back to dashboard</Link></FullPage>;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { fbUser, loading } = useAuth();
  if (loading) return null;
  if (fbUser) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export default function App() {
  if (!firebaseConfigured) return <SetupNeeded />;
  return (
    <Boundary>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
        <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
        <Route path="/forgot-password" element={<GuestOnly><Forgot /></GuestOnly>} />
        <Route path="/app" element={<RequireAuth><AppLayout /></RequireAuth>}>
          <Route index element={<Dashboard />} />
          <Route path="bots" element={<Bots />} />
          <Route path="bots/:id" element={<BotDetail />} />
          <Route path="marketplace" element={<Marketplace />} />
          <Route path="support" element={<Support />} />
          <Route path="plans" element={<Plans />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="/admin/*" element={<RequireAuth staff><AdminLayoutRoutes /></RequireAuth>} />
        <Route path="*" element={<FullPage code="404" title="Page not found" text="The page you're looking for doesn't exist or has moved."><Link className="btn btn-primary" to="/">Go home</Link></FullPage>} />
      </Routes>
    </Boundary>
  );
}

export { ErrorState };

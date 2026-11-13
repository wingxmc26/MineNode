import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { auth } from '../firebase';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Field, Icon, Logo } from '../components/ui';

function fbError(e: any): string {
  const map: Record<string, string> = {
    'auth/invalid-credential': 'Incorrect email or password.',
    'auth/wrong-password': 'Incorrect email or password.',
    'auth/user-not-found': 'Incorrect email or password.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/email-already-in-use': 'An account with this email already exists.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
    'auth/network-request-failed': 'Network error. Check your connection.',
    'auth/user-disabled': 'This account has been disabled.',
    'auth/operation-not-allowed': 'Email/Password sign-in is not enabled in Firebase Console › Authentication › Sign-in method.',
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'The Firebase API key is invalid. Check VITE_FIREBASE_API_KEY.',
  };
  return map[e?.code] ?? e?.message ?? 'Something went wrong';
}

function Shell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-md animate-fade-up">
        <Link to="/" className="mb-6 flex justify-center text-2xl"><Logo /></Link>
        <div className="glass p-6 sm:p-8">
          <h1 className="text-2xl font-extrabold">{title}</h1>
          <p className="mb-6 mt-1 text-sm text-slate-400">{subtitle}</p>
          {children}
        </div>
        <p className="mt-5 text-center text-sm text-slate-400">{footer}</p>
      </div>
    </div>
  );
}

export function Login() {
  const nav = useNavigate();
  const loc = useLocation() as any;
  const { notice, clearNotice } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(''); clearNotice(); setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      nav(loc.state?.from ?? '/app', { replace: true });
    } catch (e) { setErr(fbError(e)); } finally { setBusy(false); }
  };

  return (
    <Shell title="Welcome back" subtitle="Sign in to manage your bots." footer={<>New to MineNode? <Link className="font-bold text-cyan-300" to="/register">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        {(notice || err) && <div role="alert" className="flex gap-2 rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />{notice || err}</div>}
        <Field label="Email"><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
        <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></Field>
        <div className="text-right"><Link to="/forgot-password" className="text-xs font-bold text-cyan-300">Forgot password?</Link></div>
        <Button variant="primary" className="w-full" loading={busy} type="submit">Sign in</Button>
      </form>
    </Shell>
  );
}

export function Register() {
  const nav = useNavigate();
  const { refresh } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (password.length < 8) return setErr('Use at least 8 characters for your password.');
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      sendEmailVerification(cred.user).catch(() => undefined);
      await api('/me', { method: 'PATCH', body: { displayName: name.trim() } }).catch(() => undefined);
      await refresh();
      nav('/app', { replace: true });
    } catch (e) { setErr(fbError(e)); } finally { setBusy(false); }
  };

  return (
    <Shell title="Create your account" subtitle="Start hosting Minecraft bots in minutes." footer={<>Already have an account? <Link className="font-bold text-cyan-300" to="/login">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        {err && <div role="alert" className="flex gap-2 rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />{err}</div>}
        <Field label="Display name"><input className="input" required maxLength={40} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} placeholder="Steve" /></Field>
        <Field label="Email"><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
        <Field label="Password" hint="At least 8 characters."><input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button variant="primary" className="w-full" loading={busy} type="submit">Create account</Button>
        <p className="text-center text-xs text-slate-500">We'll send a verification email to confirm your address.</p>
      </form>
    </Shell>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await sendPasswordResetEmail(auth, email.trim()); setSent(true); }
    catch (e: any) {
      // Do not reveal whether an account exists.
      if (e?.code === 'auth/user-not-found') setSent(true); else setErr(fbError(e));
    } finally { setBusy(false); }
  };
  return (
    <Shell title="Reset your password" subtitle="We'll email you a link to choose a new one." footer={<Link className="font-bold text-cyan-300" to="/login">Back to sign in</Link>}>
      {sent ? (
        <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-4 text-sm text-emerald-200">If an account exists for <b>{email}</b>, a reset link is on its way. Check your spam folder too.</div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {err && <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{err}</div>}
          <Field label="Email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
          <Button variant="primary" className="w-full" loading={busy} type="submit">Send reset link</Button>
        </form>
      )}
    </Shell>
  );
}

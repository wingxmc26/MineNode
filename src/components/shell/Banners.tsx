import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Wrench, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';

const LEVEL = {
  info: { box: 'border-info/25 bg-info/10 text-ink', icon: <Info className="h-4 w-4 text-info" /> },
  warning: { box: 'border-warn/30 bg-warn/10 text-ink', icon: <AlertTriangle className="h-4 w-4 text-warn" /> },
  success: { box: 'border-go/30 bg-go/10 text-ink', icon: <CheckCircle2 className="h-4 w-4 text-go" /> },
} as const;

const keyFor = (msg: string) => `mn.dismissed.${msg.length}.${Array.from(msg).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}`;

/** Announcement from the administrators + maintenance notice + "verify your email" reminder. */
export function Banners() {
  const { publicSettings, account, isAdmin, resendVerification } = useAuth();
  const { announcement, maintenance } = publicSettings;
  const [dismissed, setDismissed] = useState(false);
  const [verifyNote, setVerifyNote] = useState<string | null>(null);

  // A new announcement text always shows again, even if an older one was dismissed.
  useEffect(() => {
    if (!announcement) return;
    try { setDismissed(sessionStorage.getItem(keyFor(announcement.message)) === '1'); } catch { setDismissed(false); }
  }, [announcement?.message]);

  const dismiss = () => {
    setDismissed(true);
    if (announcement) { try { sessionStorage.setItem(keyFor(announcement.message), '1'); } catch { /* private mode */ } }
  };

  const unverified = !!account && account.emailVerified === false;

  return (
    <div className="space-y-2 empty:hidden">
      {maintenance.enabled && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm">
          <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <p className="text-ink">
            <span className="font-semibold">Maintenance mode. </span>
            <span className="text-ink-2">
              {isAdmin ? 'Only administrators can start or restart bots right now. ' : 'Starting and restarting bots is paused. Bots that are already running are not affected. '}
              {maintenance.message}
            </span>
          </p>
        </div>
      )}

      {announcement && !dismissed && (
        <div role="status" className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${LEVEL[announcement.level].box}`}>
          <span className="mt-0.5 shrink-0">{LEVEL[announcement.level].icon}</span>
          <p className="min-w-0 flex-1 break-words">{announcement.message}</p>
          <button type="button" onClick={dismiss} aria-label="Dismiss announcement" className="btn btn-ghost btn-icon btn-sm -my-1 -mr-1.5 shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {unverified && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm">
          <span className="text-ink">{verifyNote || 'Verify your email address to keep your account. Check your inbox for the link.'}</span>
          <button
            type="button"
            className="font-semibold text-warn underline-offset-2 hover:underline"
            onClick={async () => {
              try { await resendVerification(); setVerifyNote('Verification email sent. It can take a minute to arrive.'); }
              catch { setVerifyNote('Could not send the email right now. Try again in a few minutes.'); }
            }}
          >
            Send it again
          </button>
        </div>
      )}
    </div>
  );
}

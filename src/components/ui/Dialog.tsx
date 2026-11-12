import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Open dialogs, innermost last. Only the innermost one reacts to Esc and Tab (a confirm box on top of a drawer). */
const dialogStack: object[] = [];

/** Focus handling shared by drawers and modals: focus moves in, Tab stays inside, Esc closes, focus returns. */
function useDialogBehaviour(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const token = {};
    dialogStack.push(token);
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>('[data-autofocus]') || node?.querySelector<HTMLElement>(FOCUSABLE);
    (first || node)?.focus({ preventScroll: true });

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !node) return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) { e.preventDefault(); return; }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const at = dialogStack.indexOf(token);
      if (at >= 0) dialogStack.splice(at, 1);
      document.body.style.overflow = prevOverflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, [open, ref]);
}

interface BaseProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** Shown under the title. */
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Optional element rendered left of the title (an avatar, for instance). */
  lead?: React.ReactNode;
}

function Header({ id, lead, title, subtitle, onClose }: { id: string; lead?: React.ReactNode; title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3 border-b border-edge px-5 py-4">
      {lead}
      <div className="min-w-0 flex-1">
        <h2 id={id} className="truncate text-base font-semibold text-ink">{title}</h2>
        {subtitle && <div className="mt-0.5 text-[13px] text-ink-2">{subtitle}</div>}
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="btn btn-ghost btn-icon btn-sm -mr-1.5 shrink-0">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/** Slide-over from the right. Full width on phones. */
export function Drawer({ open, onClose, title, subtitle, children, footer, lead, width = 580 }: BaseProps & { width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogBehaviour(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="absolute right-0 top-0 flex h-full w-full animate-drawer-in flex-col border-l border-edge bg-surface shadow-2xl shadow-black/50 outline-none sm:max-w-[var(--drawer-w)]"
        style={{ ['--drawer-w' as any]: `${width}px` }}
      >
        <Header id={titleId} lead={lead} title={title} subtitle={subtitle} onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && <div className="border-t border-edge bg-ground/60 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/** Centered dialog (bottom sheet on phones). */
export function Modal({ open, onClose, title, subtitle, children, footer, lead, maxWidth = 520 }: BaseProps & { maxWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogBehaviour(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[92vh] w-full animate-pop-in flex-col rounded-t-2xl border border-edge bg-surface shadow-2xl shadow-black/50 outline-none sm:rounded-2xl sm:max-w-[var(--modal-w)]"
        style={{ ['--modal-w' as any]: `${maxWidth}px` }}
      >
        <Header id={titleId} lead={lead} title={title} subtitle={subtitle} onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-edge px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/** Yes/no question that needs an explicit answer (deleting a bot, discarding edits). */
export function ConfirmDialog({
  open, title, body, confirmLabel, tone = 'danger', busy, onConfirm, onCancel,
}: {
  open: boolean; title: string; body: React.ReactNode; confirmLabel: string; tone?: 'danger' | 'primary'; busy?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      maxWidth={440}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" data-autofocus className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-ink-2">{body}</div>
    </Modal>
  );
}

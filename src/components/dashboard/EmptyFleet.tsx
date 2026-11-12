import React from 'react';
import { Plus } from 'lucide-react';
import { PixelAvatar } from '../ui/PixelAvatar.js';
import { useUI } from '../../context/UIContext.js';

/** First-run screen: one thing to do, and what happens next. */
export function EmptyFleet({ onNew }: { onNew: () => void }) {
  const { openSupport } = useUI();
  return (
    <section className="panel mx-auto mt-4 max-w-2xl px-6 py-12 text-center sm:px-12" aria-labelledby="empty-title">
      <div className="mx-auto flex w-fit items-end gap-2" aria-hidden="true">
        <PixelAvatar name="sentinel" size={44} className="opacity-60" />
        <PixelAvatar name="Bot_1042" size={64} />
        <PixelAvatar name="keeper" size={44} className="opacity-60" />
      </div>
      <h2 id="empty-title" className="mt-6 font-pixel text-3xl font-bold leading-tight text-ink">Your first bot is a minute away</h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-2">
        Enter your server address and pick a name. The bot joins like a normal player, stays online while you are away, and rejoins by itself after a restart.
      </p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <button type="button" className="btn btn-primary btn-lg" onClick={onNew}><Plus className="h-5 w-5" /> Create your first bot</button>
        <button type="button" className="btn btn-ghost btn-lg" onClick={() => openSupport({ type: 'general' })}>Ask for help</button>
      </div>
    </section>
  );
}

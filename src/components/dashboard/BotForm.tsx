import React, { useState } from 'react';
import { Crosshair, Eye, EyeOff, Fish, Footprints, Shield, Upload, Utensils, Zap } from 'lucide-react';
import { Switch } from '../ui/Switch.js';
import { VERSIONS, type Draft, type HostType } from './draft.js';

interface Props {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  hasSavedPassword: boolean;
  /** Field to flag after a failed save attempt. */
  invalidField?: string;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 border-b border-edge px-5 py-5 last:border-b-0">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {hint && <p className="mt-0.5 text-[13px] text-ink-3">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** The "Settings" tab: connection, sign-in, reconnect behaviour, automations and the custom quick action. */
export function BotForm({ draft, onChange, hasSavedPassword, invalidField }: Props) {
  const [showPassword, setShowPassword] = useState(false);
  const bad = (f: string) => (invalidField === f ? true : undefined);

  const pickHost = (hostType: HostType) => {
    const patch: Partial<Draft> = { hostType };
    if (hostType === 'railway') patch.serverHost = 'railway.app';
    else if (hostType === 'render') patch.serverHost = 'render.com';
    onChange(patch);
  };

  return (
    <div>
      <Section title="Server" hint="Where the bot connects.">
        <label className="field">
          <span className="field-label">Name</span>
          <input
            id="field-name"
            className="input"
            value={draft.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Lobby keeper"
            maxLength={60}
            aria-invalid={bad('name')}
            data-autofocus
          />
        </label>

        <label className="field">
          <span className="field-label">Hosted on</span>
          <select className="select" value={draft.hostType} onChange={(e) => pickHost(e.target.value as HostType)}>
            <option value="custom">My own server address</option>
            <option value="railway">Railway</option>
            <option value="render">Render</option>
          </select>
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_120px]">
          <label className="field">
            <span className="field-label">Server address</span>
            <input
              id="field-serverHost"
              className="input font-mono"
              value={draft.serverHost}
              onChange={(e) => onChange({ serverHost: e.target.value })}
              placeholder="play.example.net"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={bad('serverHost')}
            />
            <span className="field-hint">{/\s/.test(draft.serverHost) ? 'Spaces are removed when you save.' : 'A domain or IP address, without the port.'}</span>
          </label>
          <label className="field">
            <span className="field-label">Port</span>
            <input
              id="field-serverPort"
              className="input font-mono tabular-nums"
              type="number"
              min={1}
              max={65535}
              value={Number.isFinite(draft.serverPort) ? draft.serverPort : ''}
              onChange={(e) => onChange({ serverPort: e.target.value === '' ? NaN : Number(e.target.value) })}
              aria-invalid={bad('serverPort')}
            />
          </label>
        </div>
      </Section>

      <Section title="Identity" hint="How the bot appears in the game.">
        <label className="field">
          <span className="field-label">In-game name</span>
          <input
            id="field-botUsername"
            className="input font-mono"
            value={draft.botUsername}
            onChange={(e) => onChange({ botUsername: e.target.value })}
            placeholder="Bot_1234"
            maxLength={32}
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={bad('botUsername')}
          />
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="field">
            <span className="field-label">Account type</span>
            <select className="select" value={draft.authType} onChange={(e) => onChange({ authType: e.target.value as Draft['authType'] })}>
              <option value="offline">Offline (cracked servers)</option>
              <option value="microsoft">Microsoft account (premium)</option>
            </select>
            {draft.authType === 'microsoft' && <span className="field-hint">When you start the bot, a code appears here to sign in at microsoft.com/link.</span>}
          </label>
          <label className="field">
            <span className="field-label">Game version</span>
            <select className="select" value={draft.version} onChange={(e) => onChange({ version: e.target.value })}>
              {VERSIONS.map((v) => <option key={v} value={v}>{v === 'auto' ? 'Detect automatically' : v}</option>)}
            </select>
          </label>
        </div>
      </Section>

      <Section title="Staying connected">
        <Switch
          checked={draft.autoReconnect}
          onChange={(v) => onChange({ autoReconnect: v })}
          label="Rejoin after a disconnect"
          description="The bot reconnects by itself when the server restarts or the connection drops."
        />
        {draft.autoReconnect && (
          <label className="field max-w-[220px]">
            <span className="field-label">Wait before rejoining (seconds)</span>
            <input
              className="input tabular-nums"
              type="number"
              min={5}
              max={300}
              value={Number.isFinite(draft.reconnectDelay) ? draft.reconnectDelay : ''}
              onChange={(e) => onChange({ reconnectDelay: e.target.value === '' ? NaN : Number(e.target.value) })}
              onBlur={() => onChange({ reconnectDelay: Math.min(300, Math.max(5, Number.isFinite(draft.reconnectDelay) ? Math.round(draft.reconnectDelay) : 15)) })}
            />
            <span className="field-hint">Between 5 and 300.</span>
          </label>
        )}
      </Section>

      <Section title="Server login" hint="For servers that ask players to /login or /register.">
        <Switch
          checked={draft.autoLogin}
          onChange={(v) => onChange({ autoLogin: v })}
          label="Log in automatically"
          description="The bot answers the server's login or register prompt with your password."
        />
        {draft.autoLogin && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="field">
              <span className="field-label">Password</span>
              <div className="relative">
                <input
                  className="input pr-10 font-mono"
                  type={showPassword ? 'text' : 'password'}
                  value={draft.loginPassword}
                  onChange={(e) => onChange({ loginPassword: e.target.value })}
                  placeholder={hasSavedPassword ? 'Saved. Type to replace it' : 'Password for /login and /register'}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <span className="field-hint">{hasSavedPassword ? 'Leave empty to keep the saved password. It is stored encrypted.' : 'Stored encrypted. It is never shown again.'}</span>
            </label>
            <label className="field">
              <span className="field-label">Command</span>
              <select className="select" value={draft.loginCommand} onChange={(e) => onChange({ loginCommand: e.target.value })}>
                <option value="auto">Detect from the server's message</option>
                <option value="/login {password}">Always /login</option>
                <option value="/register {password} {password}">Always /register</option>
              </select>
            </label>
          </div>
        )}
      </Section>

      <Section title="Automations" hint="What the bot does on its own while it is in the game.">
        <div className="space-y-4">
          <Switch icon={<Utensils className="h-4 w-4" />} checked={draft.autoEat} onChange={(v) => onChange({ autoEat: v })} label="Eat when hungry" description="Uses food from the inventory." />
          <Switch icon={<Shield className="h-4 w-4" />} checked={draft.autoArmor} onChange={(v) => onChange({ autoArmor: v })} label="Wear the best armor" description="Equips the strongest armor it carries." />
          <Switch icon={<Zap className="h-4 w-4" />} checked={draft.autoTotem} onChange={(v) => onChange({ autoTotem: v })} label="Hold a totem" description="Moves a Totem of Undying to the off-hand." />
          <Switch icon={<Footprints className="h-4 w-4" />} checked={draft.afkAntiKick} onChange={(v) => onChange({ afkAntiKick: v })} label="Avoid AFK kicks" description="Makes small random movements so idle checks pass." />
          <Switch icon={<Crosshair className="h-4 w-4" />} checked={draft.guardMode} onChange={(v) => onChange({ guardMode: v })} label="Guard mode" description="Fights nearby hostile mobs." />
          <Switch icon={<Fish className="h-4 w-4" />} checked={draft.autoFish} onChange={(v) => onChange({ autoFish: v })} label="Fish automatically" description="Casts and reels in when it holds a fishing rod." />
          <Switch icon={<Upload className="h-4 w-4" />} checked={draft.autoUpload} onChange={(v) => onChange({ autoUpload: v })} label="Save logs to your account" description="Uploads console logs so you can read them later." />
        </div>
      </Section>

      <Section title="Quick action button" hint="A shortcut in the console that runs a command on a player.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="field">
            <span className="field-label">Button label</span>
            <input className="input" value={draft.customCommandName} onChange={(e) => onChange({ customCommandName: e.target.value })} placeholder="Edit" maxLength={24} />
          </label>
          <label className="field">
            <span className="field-label">Command</span>
            <input className="input font-mono" value={draft.customCommandPattern} onChange={(e) => onChange({ customCommandPattern: e.target.value })} placeholder="/edit {player}" maxLength={120} spellCheck={false} />
            <span className="field-hint">{'{player}'} is replaced with the player's name.</span>
          </label>
        </div>
      </Section>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { command, type Session } from '@/lib/api/session';

const INPUT_CLASS =
  'w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const BTN_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-60';

export function AccessReauthPrompt({
  revision,
  onVerified,
}: {
  revision: string;
  onVerified: (next: Session) => void;
}) {
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await command('auth/reauth', { password, otp }, revision);
      setPassword('');
      setOtp('');
      if (next) onVerified(next);
    } catch {
      setError('Authenticator verification failed. Check your password and current 6-digit TOTP code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={e => void handleSubmit(e)}
      className="grid gap-3 rounded border border-amber-700/40 bg-amber-50 p-3 sm:grid-cols-3"
    >
      <p className="text-xs font-semibold text-[#92400E] sm:col-span-3">
        Fresh authenticator verification (TOTP) is required for access changes (valid for 5 minutes).
      </p>
      {error && (
        <p role="alert" className="text-xs text-destructive sm:col-span-3">
          {error}
        </p>
      )}
      <label className="space-y-1 text-xs font-semibold">
        Password
        <input
          type="password"
          required
          autoComplete="current-password"
          className={INPUT_CLASS}
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
      </label>
      <label className="space-y-1 text-xs font-semibold">
        Authenticator code
        <input
          type="text"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className={INPUT_CLASS}
          value={otp}
          onChange={e => setOtp(e.target.value)}
        />
      </label>
      <div className="flex items-end">
        <button type="submit" disabled={busy} className={BTN_PRIMARY}>
          {busy ? 'Verifying…' : 'Verify MFA'}
        </button>
      </div>
    </form>
  );
}

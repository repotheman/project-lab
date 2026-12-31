'use client';

import { useState } from 'react';
import { command, type Session } from '@/lib/api/session';
import { Alert, Button, Input } from '@/components/ui';
import { AlertTriangleIcon, ShieldIcon } from '@/components/pilot/icons';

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
      className="grid gap-3 rounded-[10px] border border-[#e5c65c] bg-[#fff9e6] p-3.5 sm:grid-cols-3"
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold text-[#6e5000] sm:col-span-3">
        <ShieldIcon size={14} className="shrink-0" />
        Fresh authenticator verification (TOTP) is required for protected changes (valid for 5 minutes).
      </p>
      {error && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={14} />} className="sm:col-span-3">
          {error}
        </Alert>
      )}
      <label className="grid gap-1 text-xs font-medium text-[#111111]">
        Password
        <Input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
      </label>
      <label className="grid gap-1 text-xs font-medium text-[#111111]">
        Authenticator code
        <Input
          type="text"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          className="lb-mono tracking-[0.18em]"
          value={otp}
          onChange={e => setOtp(e.target.value)}
        />
      </label>
      <div className="flex items-end">
        <Button type="submit" variant="primary" size="md" loading={busy}>
          {busy ? 'Verifying…' : 'Verify MFA'}
        </Button>
      </div>
    </form>
  );
}

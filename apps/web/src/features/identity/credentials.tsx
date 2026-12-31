'use client';

import { useState } from 'react';
import { z } from 'zod';
import { Alert, Button } from '@/components/ui';
import { AlertTriangleIcon, EyeIcon, EyeOffIcon, ShieldIcon } from '@/components/pilot/icons';
import { useSchemaForm } from '@/hooks/use-schema-form';

const credentials = z.object({
  login: z.string().trim().min(1, 'Enter your username.').max(64),
  password: z.string().min(1, 'Enter your password.').max(256),
  otp: z.string().regex(/^(?:[0-9]{6})?$/, 'Enter the six digits shown by your authenticator.'),
});

const reset = z.object({
  code: z.string().trim().min(1, 'Enter your recovery code.'),
  newPassword: z.string().refine(p => [...p].length >= 15 && [...p].length <= 128 && !!p.trim(),
    'Use 15 to 128 characters.'),
  repeat: z.string(),
}).refine(input => input.newPassword === input.repeat,
  { message: 'Passwords do not match.', path: ['repeat'] });

type Props = { submit: (value: object) => Promise<void>; busy: boolean };

const fieldCls =
  'h-11 w-full rounded-[8px] border border-[#d0d0d0] bg-white px-3 text-sm text-[#111111] placeholder:text-[#666e78] focus-visible:border-black focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-black aria-[invalid=true]:border-[#fe432a]';

export function Credentials({ locked, submit, busy }: Props & { locked: boolean }) {
  const { register, handleSubmit, formState: { errors } } = useSchemaForm(credentials);
  const [showPassword, setShowPassword] = useState(false);
  const errorList = Object.values(errors);
  return (
    <form
      className="grid gap-4"
      onSubmit={handleSubmit(({ login, password, otp }) =>
        submit({ ...(locked ? {} : { login }), password, ...(otp ? { otp } : {}) }))}
      noValidate
    >
      {locked ? (
        <input type="hidden" {...register('login', { value: 'locked' })} />
      ) : (
        <div className="grid gap-1.5">
          <label htmlFor="lb-login-username" className="text-[13px] font-medium text-[#111111]">
            Username
          </label>
          <input
            id="lb-login-username"
            autoComplete="username"
            placeholder="Enter your staff username"
            aria-invalid={Boolean(errors.login)}
            className={fieldCls}
            {...register('login')}
          />
        </div>
      )}

      <div className="grid gap-1.5">
        <label htmlFor="lb-login-password" className="text-[13px] font-medium text-[#111111]">
          Password
        </label>
        <div className="relative">
          <input
            id="lb-login-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Enter your password"
            aria-invalid={Boolean(errors.password)}
            className={`${fieldCls} pr-11`}
            {...register('password')}
          />
          <button
            type="button"
            data-lb-control="true"
            onClick={() => setShowPassword(value => !value)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-[8px] text-[#59606a] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black"
          >
            {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
          </button>
        </div>
      </div>

      <div className="grid gap-1.5">
        <label
          htmlFor="lb-login-otp"
          className="flex items-center justify-between text-[13px] font-medium text-[#111111]"
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldIcon size={14} className="text-[#1c3b36]" />
            Authenticator code
          </span>
          <span className="text-xs font-normal text-[#59606a]">if enabled</span>
        </label>
        <input
          id="lb-login-otp"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={6}
          placeholder="000000"
          aria-invalid={Boolean(errors.otp)}
          className={`lb-mono ${fieldCls} tracking-[0.22em] placeholder:tracking-[0.22em]`}
          {...register('otp')}
        />
      </div>

      {errorList.length > 0 && (
        <div className="grid gap-2">
          {errorList.map(e => (
            <Alert key={e.message} tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              {e.message}
            </Alert>
          ))}
        </div>
      )}

      <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-1 w-full font-semibold">
        {busy ? (locked ? 'Unlocking…' : 'Signing in…') : (locked ? 'Unlock' : 'Sign in')}
      </Button>
    </form>
  );
}

export function Reset({ submit, busy }: Props) {
  const { register, handleSubmit, formState: { errors } } = useSchemaForm(reset);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const errorList = Object.values(errors);
  return (
    <form
      className="grid gap-4"
      onSubmit={handleSubmit(({ code, newPassword }) => submit({ code, newPassword }))}
      noValidate
    >
      <div className="grid gap-1.5">
        <label htmlFor="lb-reset-code" className="text-[13px] font-medium text-[#111111]">
          Recovery code
        </label>
        <input
          id="lb-reset-code"
          type="password"
          autoComplete="off"
          placeholder="Enter single-use recovery code"
          aria-invalid={Boolean(errors.code)}
          className={fieldCls}
          {...register('code')}
        />
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="lb-reset-new" className="text-[13px] font-medium text-[#111111]">
          New password
        </label>
        <div className="relative">
          <input
            id="lb-reset-new"
            type={showNewPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="15 to 128 characters"
            aria-invalid={Boolean(errors.newPassword)}
            className={`${fieldCls} pr-11`}
            {...register('newPassword')}
          />
          <button
            type="button"
            data-lb-control="true"
            onClick={() => setShowNewPassword(v => !v)}
            aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
            aria-pressed={showNewPassword}
            className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-[8px] text-[#59606a] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black"
          >
            {showNewPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
          </button>
        </div>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="lb-reset-repeat" className="text-[13px] font-medium text-[#111111]">
          Confirm password
        </label>
        <input
          id="lb-reset-repeat"
          type={showNewPassword ? 'text' : 'password'}
          autoComplete="new-password"
          placeholder="Re-enter your new password"
          aria-invalid={Boolean(errors.repeat)}
          className={fieldCls}
          {...register('repeat')}
        />
      </div>

      {errorList.length > 0 && (
        <div className="grid gap-2">
          {errorList.map(e => (
            <Alert key={e.message} tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              {e.message}
            </Alert>
          ))}
        </div>
      )}

      <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-1 w-full font-semibold">
        {busy ? 'Resetting…' : 'Reset password'}
      </Button>
    </form>
  );
}

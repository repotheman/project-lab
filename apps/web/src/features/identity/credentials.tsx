'use client';

import { z } from 'zod';
import { Button } from '@/components/ui/button';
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

export function Credentials({ locked, submit, busy }: Props & { locked: boolean }) {
  const { register, handleSubmit, formState: { errors } } = useSchemaForm(credentials);
  return <form className="grid gap-4" onSubmit={handleSubmit(({ login, password, otp }) =>
    submit({ ...(locked ? {} : { login }), password, ...(otp ? { otp } : {}) }))} noValidate>
    {locked ? <input type="hidden" {...register('login', { value: 'locked' })} /> :
      <label>Username<input autoComplete="username" {...register('login')} /></label>}
    <label>Password<input type="password" autoComplete="current-password" {...register('password')} /></label>
    <label>Authenticator code <span className="font-normal text-muted-foreground">if enabled</span>
      <input autoComplete="one-time-code" inputMode="numeric" maxLength={6} {...register('otp')} />
    </label>
    {Object.values(errors).map(e => <p role="alert" key={e.message}>{e.message}</p>)}
    <Button type="submit" disabled={busy}>{locked ? 'Unlock' : 'Sign in'}</Button>
  </form>;
}

export function Reset({ submit, busy }: Props) {
  const { register, handleSubmit, formState: { errors } } = useSchemaForm(reset);
  return <form className="grid gap-4" onSubmit={handleSubmit(({ code, newPassword }) =>
    submit({ code, newPassword }))} noValidate>
    <p className="text-sm">Use your private recovery code or contact your identity operator.</p>
    <label>Recovery code<input type="password" autoComplete="off" {...register('code')} /></label>
    <label>New password<input type="password" autoComplete="new-password" {...register('newPassword')} /></label>
    <label>Confirm password<input type="password" autoComplete="new-password" {...register('repeat')} /></label>
    {Object.values(errors).map(e => <p role="alert" key={e.message}>{e.message}</p>)}
    <Button type="submit" disabled={busy}>Reset password</Button>
  </form>;
}

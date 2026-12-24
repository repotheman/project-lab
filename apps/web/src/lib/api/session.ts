import { z } from 'zod';

const scope = z.object({
  organizationId: z.uuid(), organizationName: z.string(), membershipId: z.uuid(),
  branchId: z.uuid(), branchName: z.string(), displayName: z.string(),
  permissions: z.array(z.string()),
  organizationPermissions: z.array(z.string()).default([]),
  authorizationVersion: z.number(),
});

const session = z.object({
  userId: z.uuid(), contextRevision: z.uuid(), membershipId: z.uuid().nullable(),
  branchId: z.uuid().nullable(), scopes: z.array(scope),
  lockSeconds: z.number().positive(), idleSeconds: z.number().positive(),
});
export type Session = z.infer<typeof session>;

export class AccessError extends Error {
  constructor(public readonly status: number) {
    super('Access request failed');
  }
}

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch('/api/v1/' + path, {
    ...options, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    signal: options.signal ?? AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new AccessError(response.status);
  return response.status === 204 ? null : await response.json() as unknown;
}

export async function current(signal: AbortSignal) {
  return session.parse(await request('me', { signal }));
}

export async function workspace(revision: string, signal: AbortSignal) {
  return z.object({ branchId: z.uuid(), branchName: z.string() }).parse(
    await request('workspace', { headers: { 'X-Context-Revision': revision }, signal }),
  );
}

export type Command = 'auth/login' | 'auth/logout' | 'auth/reset' | 'auth/lock' |
  'auth/unlock' | 'auth/reauth' | 'context';

export async function command(path: Command, input: object, revision?: string) {
  const csrf = z.object({ token: z.string() }).parse(await request('auth/csrf'));
  const result = await request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf.token,
      ...(revision ? { 'X-Context-Revision': revision } : {}),
    },
    body: JSON.stringify(input),
  });
  return result === null ? null : session.parse(result);
}

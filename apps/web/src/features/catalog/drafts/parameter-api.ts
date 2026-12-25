import { z } from 'zod';
import { DraftApiError } from './api';
import { parseJsonPreservingDecimalFields } from './decimal';
import { draftParameterResponseSchema } from './schema';

const referencePin = z.object({
  referenceId: z.string().uuid(), code: z.string(), pinnedRevisionId: z.string().uuid(),
  pinnedRevision: z.number(), latestRevisionId: z.string().uuid(), latestRevision: z.number(),
  hasNewerRevision: z.boolean(),
});
const parameter = z.object({
  id: z.string(), parameterId: z.string(), revision: z.number(), reason: z.string(),
  definition: draftParameterResponseSchema, createdAt: z.string(),
  referencePin: referencePin.nullish(),
});
const usage = z.object({
  testId: z.string(), testCode: z.string(), testName: z.string(), testRevision: z.number(),
  parameterRevision: z.number(), profileCode: z.string().nullish(), profileRevision: z.number().nullish(),
});
const comparison = z.object({
  parameterId: z.string(), code: z.string(), fromRevision: z.number(), toRevision: z.number(),
  changes: z.array(z.object({
    field: z.string(), previousValue: z.string().nullable(), nextValue: z.string().nullable(), change: z.string(),
  })),
});
export type ParameterRevision = z.infer<typeof parameter>;

export async function requestDraftMaster(revision: string, path: string, signal?: AbortSignal, body?: string, key?: string) {
  const headers: Record<string, string> = { 'X-Context-Revision': revision };
  if (body && key) {
    const csrf = await fetch('/api/v1/auth/csrf', { cache: 'no-store', signal });
    if (!csrf.ok) throw new DraftApiError(csrf.status);
    headers['X-CSRF-TOKEN'] = (await csrf.json()).token;
    headers['Idempotency-Key'] = key;
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch('/api/v1/catalog/' + path, {
    method: body ? 'POST' : 'GET', headers, body, signal, cache: 'no-store',
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new DraftApiError(response.status, typeof problem.code === 'string' ? problem.code : undefined);
  }
  return parseJsonPreservingDecimalFields(await response.text(), new Set(['lower', 'upper']));
}

function request(revision: string, path: string, signal?: AbortSignal, body?: string, key?: string) {
  return requestDraftMaster(revision, 'parameters' + path, signal, body, key);
}

export async function listParameters(revision: string, q: string, kind: string, page: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ q, kind, page: String(page) });
  return z.array(parameter).parse(await request(revision, '?' + query, signal));
}

export async function parameterHistory(revision: string, id: string, page: number, signal?: AbortSignal) {
  return z.array(parameter).parse(await request(revision, `/${id}/revisions?page=${page}`, signal));
}

export async function parameterUsage(revision: string, id: string, page: number, signal?: AbortSignal) {
  return z.array(usage).parse(await request(revision, `/${id}/usage?page=${page}`, signal));
}

export async function compareParameters(revision: string, id: string, from: number, to: number, signal?: AbortSignal) {
  return comparison.parse(await request(revision, `/${id}/compare?from=${from}&to=${to}`, signal));
}

export async function saveParameter(revision: string, id: string | undefined, body: string, key: string) {
  return parameter.parse(await request(revision, id ? `/${id}/revisions` : '', AbortSignal.timeout(20000), body, key));
}

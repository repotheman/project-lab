import { estimateUtf8Bytes, parseJsonPreservingDecimalFields } from './decimal';
import {
  MAX_DRAFT_PAYLOAD_BYTES,
  clinicalDraftResponseSchema,
  draftPageResponseSchema,
} from './schema';
import type { ClinicalDraftComparison, ClinicalDraftRecord, CreateClinicalDraftPayload, DraftPage } from './types';

const EXACT_DECIMAL_KEYS = new Set(['lower', 'upper']);

export class DraftApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super('Clinical draft request failed');
  }
}

export function isAccessLossError(error: unknown): boolean {
  return error instanceof DraftApiError && (error.status === 401 || error.status === 403 || error.status === 423);
}

export function isConflictError(error: unknown): boolean {
  return error instanceof DraftApiError && error.status === 409;
}

export function formatDraftError(error: unknown): string {
  if (!(error instanceof DraftApiError)) {
    return 'Connection interrupted. Retry unchanged to verify the outcome with the same idempotency key.';
  }
  switch (error.status) {
    case 400:
      return 'Draft structure was rejected. Check parameter codes, decimal bounds, options, and required fields.';
    case 401:
      return 'Session expired or invalid. Sign in again to access clinical drafts.';
    case 403:
      return 'Access denied. Both explicit organization catalog.read and catalog.manage grants are required.';
    case 404:
      return 'Test or active department is unavailable for draft editing in this organization.';
    case 409:
      return 'A newer revision, context revision, or idempotency conflict occurred. Your unsaved edits are preserved below — reload latest revisions before submitting again.';
    case 413:
      return 'Draft payload exceeds the 128 KiB server limit. Reduce parameter, range, or note size.';
    case 422:
      return 'Validation failed. Check all fields and try again.';
    case 423:
      return 'Workstation is locked. Unlock your session to continue.';
    case 429:
      return 'Too many requests. Wait briefly before trying again.';
    default:
      return 'Clinical draft request failed. Try again.';
  }
}

async function readSafeProblemCode(response: Response): Promise<string | undefined> {
  try {
    const parsed = (await response.json()) as { code?: unknown };
    return typeof parsed.code === 'string' ? parsed.code : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchDraftHistory(
  revision: string,
  testId: string,
  page: number,
  size = 10,
  signal?: AbortSignal,
): Promise<DraftPage> {
  const safePage = Math.max(0, Math.floor(page));
  const safeSize = Math.min(25, Math.max(1, Math.floor(size)));
  const params = new URLSearchParams({
    page: String(safePage),
    size: String(safeSize),
  });
  const response = await fetch(`/api/v1/catalog/tests/${encodeURIComponent(testId)}/drafts?${params.toString()}`, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'X-Context-Revision': revision },
    signal: signal ?? AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new DraftApiError(response.status, await readSafeProblemCode(response));
  }
  const rawText = await response.text();
  const parsed = parseJsonPreservingDecimalFields(rawText, EXACT_DECIMAL_KEYS);
  return draftPageResponseSchema.parse(parsed);
}

export async function appendClinicalDraft(
  revision: string,
  testId: string,
  payload: CreateClinicalDraftPayload,
  idempotencyKey: string,
): Promise<ClinicalDraftRecord> {
  const envelopeBytes = estimateUtf8Bytes(JSON.stringify({ test: testId, request: payload }));
  if (envelopeBytes > MAX_DRAFT_PAYLOAD_BYTES) {
    throw new DraftApiError(413, 'PAYLOAD_TOO_LARGE');
  }

  const csrfResponse = await fetch('/api/v1/auth/csrf', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (!csrfResponse.ok) {
    throw new DraftApiError(csrfResponse.status, await readSafeProblemCode(csrfResponse));
  }
  const csrfData = (await csrfResponse.json()) as { token?: unknown };
  if (typeof csrfData.token !== 'string' || !csrfData.token) {
    throw new DraftApiError(403, 'CSRF_MISSING');
  }

  const response = await fetch(`/api/v1/catalog/tests/${encodeURIComponent(testId)}/drafts`, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Context-Revision': revision,
      'X-CSRF-TOKEN': csrfData.token,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new DraftApiError(response.status, await readSafeProblemCode(response));
  }
  const rawText = await response.text();
  const parsed = parseJsonPreservingDecimalFields(rawText, EXACT_DECIMAL_KEYS);
  return clinicalDraftResponseSchema.parse(parsed);
}

export async function compareClinicalDrafts(
  revision: string,
  testId: string,
  from: number,
  to: number,
  signal?: AbortSignal,
): Promise<ClinicalDraftComparison> {
  const response = await fetch(
    `/api/v1/catalog/tests/${encodeURIComponent(testId)}/drafts/compare?from=${from}&to=${to}`,
    {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      headers: { 'X-Context-Revision': revision },
      signal: signal ?? AbortSignal.timeout(20000),
    },
  );
  if (!response.ok) {
    throw new DraftApiError(response.status, await readSafeProblemCode(response));
  }
  return (await response.json()) as ClinicalDraftComparison;
}

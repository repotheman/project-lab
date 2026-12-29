import { z } from 'zod';
import { parseJsonPreservingDecimalFields } from '@/features/catalog/drafts/decimal';

const DECIMAL_KEYS = new Set([
  'amount',
  'previousAmount',
  'proposedAmount',
  'organizationAmount',
  'branchAmount',
  'orgMaxValue',
  'maxValue',
  'maxOverrideValue',
  'ceiling',
]);

export class CommercialApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super('Commercial draft request failed');
  }
}

export async function readProblemCode(response: Response): Promise<string | undefined> {
  try {
    const data = (await response.json()) as { code?: unknown };
    return typeof data.code === 'string' ? data.code : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchCsrfToken(): Promise<string> {
  const res = await fetch('/api/v1/auth/csrf', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new CommercialApiError(res.status, await readProblemCode(res));
  const data = (await res.json()) as { token?: unknown };
  if (typeof data.token !== 'string' || !data.token) throw new CommercialApiError(403, 'CSRF_MISSING');
  return data.token;
}

export async function getJson(path: string, revision: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch('/api/v1/' + path, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'X-Context-Revision': revision },
    signal: signal ?? AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new CommercialApiError(res.status, await readProblemCode(res));
  const text = await res.text();
  return parseJsonPreservingDecimalFields(text, DECIMAL_KEYS);
}

export async function mutateJson(
  method: 'POST' | 'PATCH' | 'PUT',
  path: string,
  revision: string,
  body: unknown,
  idempotencyKey?: string,
): Promise<unknown> {
  const csrf = await fetchCsrfToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Context-Revision': revision,
    'X-CSRF-TOKEN': csrf,
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await fetch('/api/v1/' + path, {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new CommercialApiError(res.status, await readProblemCode(res));
  const text = await res.text();
  return text ? parseJsonPreservingDecimalFields(text, DECIMAL_KEYS) : null;
}

export const PLAIN_DECIMAL_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
export const exactDecimalString = z
  .string()
  .refine(v => PLAIN_DECIMAL_REGEX.test(v), 'Expected a plain nonnegative decimal string without exponent notation.');
const exactDecimal = exactDecimalString;

export const branchOptionSchema = z.object({ id: z.uuid(), code: z.string().nullable(), name: z.string() });
export const categorySchema = z.object({
  id: z.uuid(),
  kind: z.enum(['CUSTOMER', 'CORPORATE']),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  version: z.number(),
});
export const scheduleSchema = z.object({
  listId: z.uuid(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  branchId: z.uuid().nullable(),
  categoryKind: z.enum(['CUSTOMER', 'CORPORATE']),
  categoryId: z.uuid(),
  categoryCode: z.string(),
  categoryName: z.string(),
  currency: z.string(),
  active: z.boolean(),
  version: z.number(),
  latestRevision: z.number(),
  latestRevisionId: z.uuid().nullable(),
  latestEffectiveFrom: z.string().nullable(),
  latestEffectiveUntil: z.string().nullable(),
});
export const priceableItemSchema = z.object({
  itemKind: z.enum(['TEST', 'PACKAGE']),
  itemId: z.uuid(),
  itemRevision: z.uuid(),
  code: z.string(),
  name: z.string(),
  groupLabel: z.string(),
  sourceRevision: z.number(),
});
export const revisionSchema = z.object({
  id: z.uuid(),
  listId: z.uuid(),
  revision: z.number(),
  currency: z.string(),
  effectiveFrom: z.string(),
  effectiveUntil: z.string().nullable(),
  reason: z.string(),
  categoryKind: z.enum(['CUSTOMER', 'CORPORATE']),
  categoryId: z.uuid(),
  parentRevision: z.uuid().nullable(),
  eligibleBranches: z.array(z.uuid()),
  testEntryCount: z.number(),
  packageEntryCount: z.number(),
  createdAt: z.string(),
});
export const inheritedEntrySchema = z.object({
  itemKind: z.enum(['TEST', 'PACKAGE']),
  itemId: z.uuid(),
  itemCode: z.string(),
  itemName: z.string(),
  departmentName: z.string(),
  itemRevision: z.uuid(),
  currency: z.string(),
  parentRevision: z.uuid(),
  organizationAmount: exactDecimal.nullable(),
  branchRevision: z.uuid().nullable(),
  branchAmount: exactDecimal.nullable(),
  orgEffectiveFrom: z.string().nullable(),
  orgEffectiveUntil: z.string().nullable(),
  branchEffectiveFrom: z.string().nullable(),
  branchEffectiveUntil: z.string().nullable(),
  inheritanceStatus: z.string(),
});
export const diffRowSchema = z.object({
  itemKind: z.enum(['TEST', 'PACKAGE']),
  itemRevision: z.uuid(),
  itemCode: z.string(),
  itemName: z.string(),
  previousAmount: exactDecimal.nullable(),
  proposedAmount: exactDecimal.nullable(),
  action: z.enum(['ADDED', 'CHANGED', 'UNCHANGED', 'REMOVED']),
});
export const bulkPreviewSchema = z.object({
  listId: z.uuid(),
  baseRevision: z.number(),
  nextRevision: z.number(),
  overlapDetected: z.boolean(),
  overlappingListIds: z.array(z.uuid()),
  rows: z.array(diffRowSchema),
});
export const savedSchema = z.object({ id: z.uuid(), listId: z.uuid(), revision: z.number() });

export type PriceBranchOption = z.infer<typeof branchOptionSchema>;
export type PriceCategoryDto = z.infer<typeof categorySchema>;
export type PriceScheduleDto = z.infer<typeof scheduleSchema>;
export type PriceableItemDto = z.infer<typeof priceableItemSchema>;
export type PriceRevisionDto = z.infer<typeof revisionSchema>;
export type PriceInheritedEntryDto = z.infer<typeof inheritedEntrySchema>;
export type PriceBulkPreviewDto = z.infer<typeof bulkPreviewSchema>;

export function formatPriceError(err: unknown): string {
  if (!(err instanceof CommercialApiError)) return 'Network error. Retry unchanged with the same request.';
  if (err.code === 'PRICE_CATEGORY_CODE_EXISTS') return 'A category with that code already exists.';
  if (err.code === 'PRICE_SCHEDULE_EXISTS') return 'A rate schedule with that code already exists.';
  if (err.code === 'PRICE_DRAFT_OVERLAP') return 'Overlapping active schedule exists for this scope, category, and currency.';
  if (err.code === 'PRICE_DRAFT_STALE' || err.code === 'PRICE_SCHEDULE_STALE' || err.code === 'PRICE_CATEGORY_STALE') {
    return 'A newer revision was saved concurrently. Reload latest data before saving again.';
  }
  if (err.code === 'MFA_REQUIRED') return 'MFA enrollment is required to modify Price Master drafts.';
  switch (err.status) {
    case 401: return 'Session expired. Sign in again.';
    case 403: return 'Access denied. Check your price.read / price.manage scope and MFA enrollment.';
    case 404: return 'Schedule, category, or branch not found in this scope.';
    case 409: return 'Conflict: concurrent update, duplicate code, or overlapping effective window. Reload and retry.';
    case 422: return 'Validation failed. Check decimal formats, codes, dates, and required reason.';
    case 423: return 'Workstation is locked.';
    default: return 'Price Master request failed. Try again.';
  }
}

export async function fetchPriceBranches(rev: string, signal?: AbortSignal) {
  return z.array(branchOptionSchema).parse(await getJson('catalog/price-drafts/branches', rev, signal));
}
export async function fetchPriceItems(rev: string, signal?: AbortSignal) {
  return z.array(priceableItemSchema).parse(await getJson('catalog/price-drafts/items', rev, signal));
}
export async function fetchPriceCategories(rev: string, signal?: AbortSignal) {
  const page = z.object({ items: z.array(categorySchema), total: z.number() }).parse(
    await getJson('catalog/price-drafts/categories?page=0&size=100', rev, signal),
  );
  return page.items;
}
export async function createPriceCategory(rev: string, key: string, body: { kind: 'CUSTOMER' | 'CORPORATE'; code: string; name: string }) {
  return categorySchema.parse(await mutateJson('POST', 'catalog/price-drafts/categories', rev, body, key));
}
export async function fetchPriceSchedules(rev: string, signal?: AbortSignal) {
  const page = z.object({ items: z.array(scheduleSchema), total: z.number() }).parse(
    await getJson('catalog/price-drafts/schedules?page=0&size=100', rev, signal),
  );
  return page.items;
}
export async function createPriceSchedule(rev: string, key: string, body: {
  code: string; name: string; description?: string | null; branchId: string | null;
  categoryKind: 'CUSTOMER' | 'CORPORATE'; categoryId: string; currency: string;
}) {
  return scheduleSchema.parse(await mutateJson('POST', 'catalog/price-drafts/schedules', rev, body, key));
}
export async function fetchPriceHistory(rev: string, listId: string, signal?: AbortSignal) {
  const page = z.object({ items: z.array(revisionSchema), total: z.number() }).parse(
    await getJson(`catalog/price-drafts/schedules/${encodeURIComponent(listId)}/history?page=0&size=25`, rev, signal),
  );
  return page;
}
export async function fetchPriceComparison(
  rev: string,
  params: { branchId: string; orgRevisionId: string; branchRevisionId?: string | null; q?: string },
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams({ branchId: params.branchId, orgRevisionId: params.orgRevisionId });
  if (params.branchRevisionId) qs.set('branchRevisionId', params.branchRevisionId);
  if (params.q) qs.set('q', params.q);
  return z.array(inheritedEntrySchema).parse(await getJson('catalog/price-drafts/compare?' + qs.toString(), rev, signal));
}
export async function previewPriceBulk(rev: string, listId: string, body: unknown) {
  return bulkPreviewSchema.parse(
    await mutateJson('POST', `catalog/price-drafts/schedules/${encodeURIComponent(listId)}/preview`, rev, body),
  );
}
export async function savePriceBulkRevision(rev: string, key: string, listId: string, body: unknown) {
  return savedSchema.parse(
    await mutateJson('POST', `catalog/price-drafts/schedules/${encodeURIComponent(listId)}/revisions`, rev, body, key),
  );
}

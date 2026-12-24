import { z } from 'zod';
import { CommercialApiError, getJson, mutateJson } from '@/features/price-draft-preview/api';

const exactDecimal = z.union([z.string(), z.number()]).transform(String);

export const discountBranchSchema = z.object({ id: z.uuid(), code: z.string().nullable(), name: z.string() });
export const discountSummarySchema = z.object({
  definitionId: z.uuid(),
  code: z.string(),
  kind: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
  latestName: z.string(),
  active: z.boolean(),
  latestOrgRevision: z.number(),
  latestOrgRevisionId: z.uuid(),
  orgMaxValue: exactDecimal,
  maxOverrideValue: exactDecimal.nullable(),
  unit: z.string(),
  overrideMode: z.enum(['LOCKED', 'TIGHTEN_ONLY', 'BOUNDED_REPLACEMENT']),
  effectiveFrom: z.string(),
  effectiveUntil: z.string().nullable(),
  eligibleBranches: z.array(z.uuid()),
  createdAt: z.string(),
});
export const discountRevisionSchemaDto = z.object({
  id: z.uuid(),
  definitionId: z.uuid(),
  code: z.string(),
  kind: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
  branchId: z.uuid().nullable(),
  revision: z.number(),
  name: z.string(),
  active: z.boolean(),
  parentRevision: z.uuid().nullable(),
  maxValue: exactDecimal,
  maxOverrideValue: exactDecimal.nullable(),
  unit: z.string(),
  overrideMode: z.enum(['LOCKED', 'TIGHTEN_ONLY', 'BOUNDED_REPLACEMENT']),
  requiresReason: z.boolean(),
  requiresApprovalRef: z.boolean(),
  allowManualEntry: z.boolean(),
  effectiveFrom: z.string(),
  effectiveUntil: z.string().nullable(),
  eligibleBranches: z.array(z.uuid()),
  reason: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
});
export const discountRestrictionSchema = z.object({
  id: z.uuid(),
  membershipId: z.uuid(),
  employeeName: z.string(),
  branchId: z.uuid().nullable(),
  definitionId: z.uuid(),
  definitionCode: z.string(),
  operationCode: z.string(),
  fieldName: z.enum(['maxValue', 'entryModes', 'requiredChecks']),
  kind: z.enum(['CEILING', 'SUBSET', 'ADD_CHECKS']),
  ceiling: exactDecimal.nullable(),
  unit: z.string().nullable(),
  items: z.array(z.string()).nullable(),
  validFrom: z.string(),
  validUntil: z.string().nullable(),
  approvedChangeRef: z.uuid(),
  reason: z.string(),
  revoked: z.boolean(),
  revokedAt: z.string().nullable(),
  createdBy: z.uuid(),
  createdAt: z.string(),
});
export const discountAuditSchema = z.object({
  id: z.uuid(),
  branchId: z.uuid().nullable(),
  actorKind: z.string(),
  actorId: z.uuid().nullable(),
  targetScope: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.uuid(),
  changesJson: z.string(),
  createdAt: z.string(),
});
export const discountSavedSchema = z.object({ id: z.uuid(), definitionId: z.uuid(), revision: z.number() });
export const discountEffectivePreviewSchema = z.object({
  definitionId: z.uuid(),
  code: z.string(),
  kind: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
  branchId: z.uuid(),
  membershipId: z.uuid().nullable(),
  operationCode: z.string().nullable(),
  inheritanceStatus: z.enum(['INHERITED', 'OVERRIDDEN']),
  overrideMode: z.enum(['LOCKED', 'TIGHTEN_ONLY', 'BOUNDED_REPLACEMENT']),
  maxValue: exactDecimal,
  maxOverrideValue: exactDecimal.nullable(),
  unit: z.string(),
  entryModes: z.array(z.string()),
  requiredChecks: z.array(z.string()),
  appliedRestrictions: z.array(z.object({ restrictionId: z.uuid(), changeRef: z.uuid(), branchId: z.uuid().nullable(), fieldName: z.string() })),
});

export type DiscountBranchDto = z.infer<typeof discountBranchSchema>;
export type DiscountSummaryDto = z.infer<typeof discountSummarySchema>;
export type DiscountRevisionDto = z.infer<typeof discountRevisionSchemaDto>;
export type DiscountRestrictionDto = z.infer<typeof discountRestrictionSchema>;
export type DiscountAuditDto = z.infer<typeof discountAuditSchema>;
export type DiscountEffectivePreviewDto = z.infer<typeof discountEffectivePreviewSchema>;

export function formatDiscountError(err: unknown): string {
  if (!(err instanceof CommercialApiError)) return 'Network error. Retry unchanged with the same request.';
  if (err.code === 'FRESH_MFA_REQUIRED') return 'Fresh authenticator verification (TOTP) is required. Re-verify below and retry.';
  if (err.code === 'MFA_REQUIRED') return 'MFA enrollment is required to modify discount policies.';
  if (err.code === 'SELF_TARGET_FORBIDDEN') return 'You cannot add or revoke discount restrictions on your own account.';
  if (err.code === 'DISCOUNT_CODE_EXISTS') return 'A discount definition with that code already exists.';
  if (err.code === 'DISCOUNT_STALE') return 'A newer revision was saved concurrently. Reload before saving.';
  if (err.code === 'DISCOUNT_OVERRIDE_EXCEEDS_ORG_CEILING') {
    return 'Branch override exceeds the organization-approved maximum override ceiling.';
  }
  if (err.code === 'DISCOUNT_INELIGIBLE_BRANCH') return 'This branch is not eligible to override the parent revision.';
  if (err.code?.startsWith('DISCOUNT_OVERRIDE_POLICY_')) return 'Branch override violates the organization override policy.';
  if (err.code === 'DISCOUNT_RESTRICTION_ALREADY_REVOKED') return 'This restriction is already revoked.';
  switch (err.status) {
    case 401: return 'Session expired. Sign in again.';
    case 403: return 'Access denied. Check discount permissions, branch scope, and MFA verification.';
    case 404: return 'Discount definition, branch, employee, or restriction not found.';
    case 409: return 'Conflict: concurrent revision or duplicate code. Reload and retry.';
    case 422: return 'Validation failed. Check ceiling bounds, unit, override mode, window, and reason.';
    case 423: return 'Workstation is locked.';
    default: return 'Discount Master request failed. Try again.';
  }
}

export async function fetchDiscountBranches(rev: string, signal?: AbortSignal) {
  return z.array(discountBranchSchema).parse(await getJson('billing/discount-drafts/branches', rev, signal));
}
export async function fetchDiscounts(rev: string, signal?: AbortSignal) {
  const page = z.object({ items: z.array(discountSummarySchema), total: z.number() }).parse(
    await getJson('billing/discount-drafts?page=0&size=100', rev, signal),
  );
  return page.items;
}
export async function fetchDiscountHistory(rev: string, definitionId: string, branchId: string | null, signal?: AbortSignal) {
  const qs = new URLSearchParams({ page: '0', size: '25' });
  if (branchId) qs.set('branchId', branchId);
  return z.object({ items: z.array(discountRevisionSchemaDto), total: z.number() }).parse(
    await getJson(`billing/discount-drafts/${encodeURIComponent(definitionId)}/history?${qs.toString()}`, rev, signal),
  );
}
export async function fetchDiscountAudit(rev: string, definitionId: string, signal?: AbortSignal) {
  return z.array(discountAuditSchema).parse(
    await getJson(`billing/discount-drafts/${encodeURIComponent(definitionId)}/audit?limit=50`, rev, signal),
  );
}
export async function fetchDiscountRestrictions(
  rev: string,
  filter: { definitionId?: string; membershipId?: string },
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams();
  if (filter.definitionId) qs.set('definitionId', filter.definitionId);
  if (filter.membershipId) qs.set('membershipId', filter.membershipId);
  const query = qs.toString();
  return z.array(discountRestrictionSchema).parse(
    await getJson('billing/discount-drafts/restrictions' + (query ? '?' + query : ''), rev, signal),
  );
}
export async function createDiscountDraft(rev: string, key: string, body: unknown) {
  return discountSavedSchema.parse(await mutateJson('POST', 'billing/discount-drafts', rev, body, key));
}
export async function reviseDiscountDraft(rev: string, key: string, definitionId: string, body: unknown) {
  return discountSavedSchema.parse(
    await mutateJson('POST', `billing/discount-drafts/${encodeURIComponent(definitionId)}/revisions`, rev, body, key),
  );
}
export async function previewEffectiveDiscount(rev: string, definitionId: string, body: unknown) {
  return discountEffectivePreviewSchema.parse(
    await mutateJson('POST', `billing/discount-drafts/${encodeURIComponent(definitionId)}/preview`, rev, body),
  );
}
export async function addDiscountRestriction(rev: string, key: string, definitionId: string, body: unknown) {
  return discountSavedSchema.parse(
    await mutateJson('POST', `billing/discount-drafts/${encodeURIComponent(definitionId)}/restrictions`, rev, body, key),
  );
}
export async function revokeDiscountRestriction(rev: string, key: string, restrictionId: string, body: unknown) {
  return discountSavedSchema.parse(
    await mutateJson('POST', `billing/discount-drafts/restrictions/${encodeURIComponent(restrictionId)}/revoke`, rev, body, key),
  );
}

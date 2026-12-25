import { z } from 'zod';
import { CommercialApiError, exactDecimalString, getJson, mutateJson } from '@/features/price-draft-preview/api';

const exactDecimal = exactDecimalString;

export const availableTestSchema = z.object({
  testId: z.uuid(),
  testCode: z.string(),
  testName: z.string(),
  departmentId: z.uuid(),
  departmentName: z.string(),
  definitionRevision: z.uuid(),
  clinicalRevision: z.number(),
  parameterCount: z.number(),
  specimenCount: z.number(),
});
export const packageSummarySchema = z.object({
  groupId: z.uuid(),
  kind: z.enum(['PACKAGE', 'PROFILE']),
  code: z.string(),
  name: z.string().nullable(),
  description: z.string().nullable(),
  active: z.boolean(),
  version: z.number(),
  latestRevision: z.number(),
  componentCount: z.number(),
  latestRevisionId: z.uuid().nullable(),
  updatedAt: z.string(),
});
export const availableParameterSchema = z.object({
  parameterId: z.uuid(),
  code: z.string(),
  label: z.string(),
  kind: z.string(),
  unitCode: z.string().nullable(),
  parameterRevision: z.uuid(),
  revision: z.number(),
});
export const profileSectionSchema = z.object({
  title: z.string(),
  entries: z.array(z.object({ kind: z.enum(['TEST', 'PARAMETER']), revisionId: z.uuid() })),
});
export const presentationSchema = z.object({
  heading: z.string().nullable(),
  reportingTitle: z.string().nullable(),
  reportNote: z.string().nullable(),
  sections: z.array(profileSectionSchema),
});
export const componentSchema = z.object({
  ordinal: z.number(),
  testId: z.uuid(),
  testCode: z.string(),
  testName: z.string(),
  departmentId: z.uuid(),
  departmentName: z.string(),
  definitionRevision: z.uuid(),
  clinicalRevision: z.number(),
  parameterCount: z.number(),
  specimenCount: z.number(),
  latestDefinitionRevision: z.uuid().nullish(),
  latestClinicalRevision: z.number().nullish(),
  hasNewerRevision: z.boolean().optional(),
});
export const profileParameterSchema = z.object({
  ordinal: z.number(),
  parameterId: z.uuid(),
  code: z.string(),
  label: z.string(),
  kind: z.string(),
  unitCode: z.string().nullable(),
  parameterRevision: z.uuid(),
  revision: z.number(),
  latestParameterRevision: z.uuid(),
  latestRevision: z.number(),
  hasNewerRevision: z.boolean(),
});
export const proposedPriceSchema = z.object({
  priceRevisionId: z.uuid(),
  listId: z.uuid(),
  listCode: z.string(),
  listName: z.string(),
  branchId: z.uuid().nullable(),
  categoryKind: z.string(),
  categoryId: z.uuid(),
  currency: z.string(),
  amount: exactDecimal,
  effectiveFrom: z.string(),
  effectiveUntil: z.string().nullable(),
  isDraftOnly: z.boolean(),
});
export const packageRevisionDetailSchema = z.object({
  revisionId: z.uuid(),
  groupId: z.uuid(),
  kind: z.enum(['PACKAGE', 'PROFILE']),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  active: z.boolean(),
  revision: z.number(),
  reason: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
  components: z.array(componentSchema),
  pricesVisible: z.boolean(),
  proposedPrices: z.array(proposedPriceSchema),
  overlapFindings: z.array(z.object({ testId: z.uuid(), testCode: z.string(), issues: z.array(z.string()) })),
  independentParameters: z.array(profileParameterSchema).nullish(),
  presentation: presentationSchema.nullish(),
});
export const profileDiffSchema = z.object({
  tests: z.array(z.object({
    testId: z.uuid(), testCode: z.string(), testName: z.string(),
    previousRevision: z.uuid().nullable(), nextRevision: z.uuid().nullable(),
    previousOrdinal: z.number().nullable(), nextOrdinal: z.number().nullable(), change: z.string(),
  })),
  parameters: z.array(z.object({
    parameterId: z.uuid(), code: z.string(), label: z.string(),
    previousRevision: z.uuid().nullable(), nextRevision: z.uuid().nullable(),
    previousOrdinal: z.number().nullable(), nextOrdinal: z.number().nullable(), change: z.string(),
  })),
  presentationChanged: z.boolean(),
});
export const packageSavedSchema = z.object({ id: z.uuid(), groupId: z.uuid(), revision: z.number() });

export type PackageAvailableTestDto = z.infer<typeof availableTestSchema>;
export type PackageAvailableParameterDto = z.infer<typeof availableParameterSchema>;
export type PackageSummaryDto = z.infer<typeof packageSummarySchema>;
export type PackageRevisionDetailDto = z.infer<typeof packageRevisionDetailSchema>;
export type ProfileDiffDto = z.infer<typeof profileDiffSchema>;

export function formatPackageError(err: unknown): string {
  if (!(err instanceof CommercialApiError)) return 'Network error. Retry unchanged with the same request.';
  if (err.code === 'PACKAGE_CODE_EXISTS') return 'A package or profile with that code already exists.';
  if (err.code === 'COMPOSITION_DUPLICATE_TEST') return 'Duplicate test entry rejected. Each test may appear only once.';
  if (err.code === 'COMPOSITION_STALE' || err.code === 'PACKAGE_IDENTITY_STALE') {
    return 'A newer revision was saved concurrently. Reload latest revisions before saving.';
  }
  switch (err.status) {
    case 401: return 'Session expired. Sign in again.';
    case 403: return 'Access denied. Explicit organization package.read and package.manage grants are required to edit.';
    case 404: return 'Package or referenced Test Master draft revision not found.';
    case 409: return 'Conflict: duplicate code, duplicate test, or concurrent edit. Reload and retry.';
    case 422: return 'Validation failed. Check code, name, reason, and included tests.';
    case 423: return 'Workstation is locked.';
    default: return 'Package Master request failed. Try again.';
  }
}

export async function fetchPackageAvailableTests(rev: string, signal?: AbortSignal) {
  return z.array(availableTestSchema).parse(await getJson('catalog/package-drafts/available-tests', rev, signal));
}
export async function fetchPackageAvailableParameters(rev: string, signal?: AbortSignal) {
  return z.array(availableParameterSchema).parse(await getJson('catalog/package-drafts/available-parameters', rev, signal));
}
export async function fetchProfileDiff(rev: string, groupId: string, from: number, to: number, signal?: AbortSignal) {
  return profileDiffSchema.parse(
    await getJson(`catalog/package-drafts/${encodeURIComponent(groupId)}/profile-diff?from=${from}&to=${to}`, rev, signal),
  );
}
export async function fetchPackages(rev: string, signal?: AbortSignal) {
  const page = z.object({ items: z.array(packageSummarySchema), total: z.number() }).parse(
    await getJson('catalog/package-drafts?page=0&size=100', rev, signal),
  );
  return page.items;
}
export async function fetchPackagesByKind(rev: string, kind: 'PACKAGE' | 'PROFILE', signal?: AbortSignal) {
  const page = z.object({ items: z.array(packageSummarySchema), total: z.number() }).parse(
    await getJson(`catalog/package-drafts?kind=${kind}&page=0&size=100`, rev, signal),
  );
  return page.items;
}
export async function fetchPackageHistory(rev: string, groupId: string, signal?: AbortSignal) {
  return z.object({ items: z.array(packageRevisionDetailSchema), total: z.number() }).parse(
    await getJson(`catalog/package-drafts/${encodeURIComponent(groupId)}/history?page=0&size=25`, rev, signal),
  );
}
export async function createPackageDraft(rev: string, key: string, body: {
  kind: 'PACKAGE' | 'PROFILE'; code: string; name: string; description?: string | null;
  reason: string; definitionRevisions: string[];
  parameterRevisions?: string[];
  presentation?: {
    heading?: string | null;
    reportingTitle?: string | null;
    reportNote?: string | null;
    sections?: Array<{ title: string; entries: Array<{ kind: 'TEST' | 'PARAMETER'; revisionId: string }> }>;
  } | null;
}) {
  return packageSavedSchema.parse(await mutateJson('POST', 'catalog/package-drafts', rev, body, key));
}
export async function revisePackageDraft(rev: string, key: string, groupId: string, body: {
  expectedRevision: number; name: string; reason: string; definitionRevisions: string[];
  parameterRevisions?: string[];
  presentation?: {
    heading?: string | null;
    reportingTitle?: string | null;
    reportNote?: string | null;
    sections?: Array<{ title: string; entries: Array<{ kind: 'TEST' | 'PARAMETER'; revisionId: string }> }>;
  } | null;
}) {
  return packageSavedSchema.parse(
    await mutateJson('POST', `catalog/package-drafts/${encodeURIComponent(groupId)}/revisions`, rev, body, key),
  );
}
export async function updatePackageIdentity(rev: string, key: string, groupId: string, body: {
  expectedVersion: number; description?: string | null; active?: boolean;
}) {
  return packageSummarySchema.parse(
    await mutateJson('PATCH', `catalog/package-drafts/${encodeURIComponent(groupId)}`, rev, body, key),
  );
}

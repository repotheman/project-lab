import { z } from 'zod';
import { requestDraftMaster } from './parameter-api';

const decStr = z.union([z.string(), z.number()]).nullable().transform(v => (v === null ? null : String(v)));

const rangeSchema = z.object({
  criteria: z.string(),
  display: z.string(),
  lower: decStr,
  includeLower: z.boolean().nullable(),
  upper: decStr,
  includeUpper: z.boolean().nullable(),
  purpose: z.enum(['REFERENCE', 'CRITICAL']).nullish(),
  applicability: z.object({
    sex: z.string().nullable(),
    ageUnit: z.string().nullable(),
    minAge: z.string().nullable(),
    maxAge: z.string().nullable(),
  }).nullish(),
  criticalReviewNote: z.string().nullable(),
  qualitativeValue: z.string().nullish(),
});

export const referenceRevisionSchema = z.object({
  id: z.string().uuid(),
  referenceId: z.string().uuid(),
  code: z.string(),
  revision: z.number().int(),
  reason: z.string(),
  definition: z.object({
    name: z.string(),
    description: z.string().nullish(),
    parameterKind: z.enum(['NUMERIC', 'QUALITATIVE', 'DESCRIPTIVE']),
    unit: z.object({ code: z.string(), label: z.string() }).nullish(),
    options: z.array(z.string()),
    ranges: z.array(rangeSchema),
  }),
  createdAt: z.string(),
});

const fieldChangeSchema = z.object({
  field: z.string(),
  previousValue: z.string().nullable(),
  nextValue: z.string().nullable(),
  change: z.string(),
});

export const referenceComparisonSchema = z.object({
  referenceId: z.string().uuid(),
  code: z.string(),
  fromRevision: z.number().int(),
  toRevision: z.number().int(),
  changes: z.array(fieldChangeSchema),
});

export const referenceImpactSchema = z.object({
  referenceId: z.string().uuid(),
  code: z.string(),
  latestRevision: z.number().int(),
  latestRevisionId: z.string().uuid(),
  parameters: z.array(z.object({
    parameterId: z.string().uuid(),
    parameterRevisionId: z.string().uuid(),
    code: z.string(),
    label: z.string(),
    parameterRevision: z.number().int(),
    pinnedReferenceRevision: z.number().int(),
    latestReferenceRevision: z.number().int(),
    needsAdoption: z.boolean(),
  })),
  tests: z.array(z.object({
    testId: z.string().uuid(),
    testRevisionId: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    testRevision: z.number().int(),
    pinnedReferenceRevision: z.number().int(),
    latestReferenceRevision: z.number().int(),
    needsAdoption: z.boolean(),
  })),
  profiles: z.array(z.object({
    groupId: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    profileRevision: z.number().int(),
    viaKind: z.string(),
    viaCode: z.string(),
  })),
});

export type ReferenceRevision = z.infer<typeof referenceRevisionSchema>;
export type ReferenceImpact = z.infer<typeof referenceImpactSchema>;
export type ReferenceComparison = z.infer<typeof referenceComparisonSchema>;

export async function listReferences(revision: string, q: string, kind: string, page: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ q, kind, page: String(page) });
  return z.array(referenceRevisionSchema).parse(await requestDraftMaster(revision, 'references?' + params, signal));
}

export async function referenceHistory(revision: string, id: string, page: number, signal?: AbortSignal) {
  return z.array(referenceRevisionSchema).parse(
    await requestDraftMaster(revision, `references/${encodeURIComponent(id)}/revisions?page=${page}`, signal),
  );
}

export async function referenceImpact(revision: string, id: string, signal?: AbortSignal) {
  return referenceImpactSchema.parse(
    await requestDraftMaster(revision, `references/${encodeURIComponent(id)}/impact`, signal),
  );
}

export async function compareReferences(revision: string, id: string, from: number, to: number, signal?: AbortSignal) {
  return referenceComparisonSchema.parse(
    await requestDraftMaster(revision, `references/${encodeURIComponent(id)}/compare?from=${from}&to=${to}`, signal),
  );
}

export async function saveReference(revision: string, id: string | undefined, body: string, key: string) {
  return referenceRevisionSchema.parse(
    await requestDraftMaster(revision, id ? `references/${encodeURIComponent(id)}/revisions` : 'references',
      AbortSignal.timeout(20000), body, key),
  );
}

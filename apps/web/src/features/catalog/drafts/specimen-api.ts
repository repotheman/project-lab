import { z } from 'zod';
import { requestDraftMaster } from './parameter-api';
import { draftSpecimenResponseSchema } from './schema';

const containerPin = z.object({
  containerId: z.string().uuid(), code: z.string(), pinnedRevisionId: z.string().uuid(),
  pinnedRevision: z.number(), latestRevisionId: z.string().uuid(), latestRevision: z.number(),
  hasNewerRevision: z.boolean(),
});
const specimen = z.object({
  id: z.string(), specimenId: z.string(), code: z.string(), revision: z.number(),
  reason: z.string(), definition: draftSpecimenResponseSchema, createdAt: z.string(),
  containerPin: containerPin.nullish(),
});
const specimenUsageSchema = z.array(z.object({
  testId: z.string(), testCode: z.string(), testName: z.string(), testRevision: z.number(),
  specimenRevision: z.number(), latestSpecimenRevision: z.number(), needsAdoption: z.boolean(),
}));
const specimenComparisonSchema = z.object({
  specimenId: z.string(), code: z.string(), fromRevision: z.number(), toRevision: z.number(),
  changes: z.array(z.object({
    field: z.string(), previousValue: z.string().nullable(), nextValue: z.string().nullable(), change: z.string(),
  })),
});
export type SpecimenRevision = z.infer<typeof specimen>;

export async function listSpecimens(revision: string, q: string, page: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ q, page: String(page) });
  return z.array(specimen).parse(await requestDraftMaster(revision, 'specimens?' + query, signal));
}

export async function specimenHistory(revision: string, id: string, page: number, signal?: AbortSignal) {
  return z.array(specimen).parse(await requestDraftMaster(revision, `specimens/${id}/revisions?page=${page}`, signal));
}

export async function specimenUsage(revision: string, id: string, signal?: AbortSignal) {
  return specimenUsageSchema.parse(await requestDraftMaster(revision, `specimens/${id}/usage`, signal));
}

export async function compareSpecimens(revision: string, id: string, from: number, to: number, signal?: AbortSignal) {
  return specimenComparisonSchema.parse(await requestDraftMaster(revision, `specimens/${id}/compare?from=${from}&to=${to}`, signal));
}

export async function saveSpecimen(revision: string, id: string | undefined, body: string, key: string) {
  return specimen.parse(await requestDraftMaster(revision, id ? `specimens/${id}/revisions` : 'specimens',
    AbortSignal.timeout(20000), body, key));
}

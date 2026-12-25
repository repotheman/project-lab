import { z } from 'zod';
import { requestDraftMaster } from './parameter-api';

export const containerRevisionSchema = z.object({
  id: z.string().uuid(),
  containerId: z.string().uuid(),
  code: z.string(),
  revision: z.number().int(),
  reason: z.string(),
  definition: z.object({
    name: z.string(),
    description: z.string().nullish(),
    material: z.string().nullish(),
    nominalCapacity: z.string().nullish(),
    capacityUnit: z.string().nullish(),
    closureLabel: z.string().nullish(),
    storageLabel: z.string().nullish(),
    handlingNote: z.string().nullish(),
  }),
  createdAt: z.string(),
});

const fieldChangeSchema = z.object({
  field: z.string(),
  previousValue: z.string().nullable(),
  nextValue: z.string().nullable(),
  change: z.string(),
});

export const containerComparisonSchema = z.object({
  containerId: z.string().uuid(),
  code: z.string(),
  fromRevision: z.number().int(),
  toRevision: z.number().int(),
  changes: z.array(fieldChangeSchema),
});

export const containerUsageSchema = z.object({
  containerId: z.string().uuid(),
  code: z.string(),
  latestRevision: z.number().int(),
  latestRevisionId: z.string().uuid(),
  specimens: z.array(z.object({
    specimenId: z.string().uuid(),
    specimenRevisionId: z.string().uuid(),
    code: z.string(),
    material: z.string(),
    specimenRevision: z.number().int(),
    pinnedContainerRevision: z.number().int(),
    latestContainerRevision: z.number().int(),
    needsAdoption: z.boolean(),
  })),
  tests: z.array(z.object({
    testId: z.string().uuid(),
    testRevisionId: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    testRevision: z.number().int(),
    pinnedContainerRevision: z.number().int(),
    latestContainerRevision: z.number().int(),
    needsAdoption: z.boolean(),
  })),
});

export type ContainerRevision = z.infer<typeof containerRevisionSchema>;
export type ContainerUsage = z.infer<typeof containerUsageSchema>;
export type ContainerComparison = z.infer<typeof containerComparisonSchema>;

export async function listContainers(revision: string, q: string, page: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ q, page: String(page) });
  return z.array(containerRevisionSchema).parse(await requestDraftMaster(revision, 'containers?' + params, signal));
}

export async function containerHistory(revision: string, id: string, page: number, signal?: AbortSignal) {
  return z.array(containerRevisionSchema).parse(
    await requestDraftMaster(revision, `containers/${encodeURIComponent(id)}/revisions?page=${page}`, signal),
  );
}

export async function containerUsage(revision: string, id: string, signal?: AbortSignal) {
  return containerUsageSchema.parse(
    await requestDraftMaster(revision, `containers/${encodeURIComponent(id)}/usage`, signal),
  );
}

export async function compareContainers(revision: string, id: string, from: number, to: number, signal?: AbortSignal) {
  return containerComparisonSchema.parse(
    await requestDraftMaster(revision, `containers/${encodeURIComponent(id)}/compare?from=${from}&to=${to}`, signal),
  );
}

export async function saveContainer(revision: string, id: string | undefined, body: string, key: string) {
  return containerRevisionSchema.parse(
    await requestDraftMaster(revision, id ? `containers/${encodeURIComponent(id)}/revisions` : 'containers',
      AbortSignal.timeout(20000), body, key),
  );
}

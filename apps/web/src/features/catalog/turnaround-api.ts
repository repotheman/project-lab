import { z } from 'zod';
import { getJson, mutateJson } from '@/features/price-draft-preview/api';

const revisionSchema = z.object({
  id: z.uuid(),
  branchId: z.uuid().nullable(),
  revision: z.number(),
  inherited: z.boolean(),
  branchOverrideAllowed: z.boolean().nullable(),
  parentRevisionId: z.uuid().nullable(),
  startEvent: z.string().nullable(),
  endEvent: z.string().nullable(),
  minutes: z.number().nullable(),
  hours: z.number().nullable(),
  note: z.string().nullable(),
  reason: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
});

const workspaceSchema = z.object({
  supportedEvents: z.array(z.string()),
  branches: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
  effective: z.object({
    source: z.string(),
    branchId: z.uuid().nullable(),
    overrideAllowed: z.boolean(),
    startEvent: z.string().nullable(),
    endEvent: z.string().nullable(),
    minutes: z.number().nullable(),
    hours: z.number().nullable(),
    note: z.string().nullable(),
    organizationHead: revisionSchema.nullable(),
    branchHead: revisionSchema.nullable(),
  }),
  organizationHistory: z.array(revisionSchema),
  branchHistory: z.array(revisionSchema),
  testTargets: z.array(z.object({
    testId: z.uuid(),
    testCode: z.string(),
    testName: z.string(),
    departmentName: z.string(),
    draftRevisionId: z.uuid(),
    draftRevision: z.number(),
    resolvedSource: z.string(),
    startEvent: z.string().nullable(),
    endEvent: z.string().nullable(),
    minutes: z.number().nullable(),
    hours: z.number().nullable(),
    note: z.string().nullable(),
  })),
  auditHistory: z.array(z.object({
    id: z.uuid(),
    branchId: z.uuid().nullable(),
    actorKind: z.string(),
    actorId: z.uuid().nullable(),
    targetScope: z.string(),
    action: z.string(),
    entityType: z.string(),
    entityId: z.uuid().nullable(),
    changesJson: z.string(),
    createdAt: z.string(),
  })),
});

const comparisonSchema = z.object({
  branchId: z.uuid().nullable(),
  fromRevision: z.number(),
  toRevision: z.number(),
  changes: z.array(z.object({
    field: z.string(), previousValue: z.string().nullable(), nextValue: z.string().nullable(), change: z.string(),
  })),
});

export type TurnaroundWorkspace = z.infer<typeof workspaceSchema>;
export type TurnaroundComparison = z.infer<typeof comparisonSchema>;

export async function fetchTurnaroundWorkspace(rev: string, branchId?: string, signal?: AbortSignal) {
  const q = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return workspaceSchema.parse(await getJson('catalog/turnaround-settings' + q, rev, signal));
}

export async function saveTurnaroundOrg(rev: string, key: string, body: {
  expectedRevision: number; branchOverrideAllowed: boolean;
  startEvent: string; endEvent: string; minutes?: number | null; hours?: number | null;
  note?: string | null; reason: string;
}) {
  return revisionSchema.parse(await mutateJson('POST', 'catalog/turnaround-settings/organization', rev, body, key));
}

export async function saveTurnaroundBranch(rev: string, key: string, body: {
  branchId: string; expectedRevision: number; parentRevisionId: string;
  startEvent: string; endEvent: string; minutes?: number | null; hours?: number | null;
  note?: string | null; reason: string;
}) {
  return revisionSchema.parse(await mutateJson('POST', 'catalog/turnaround-settings/branch', rev, body, key));
}

export async function restoreTurnaroundInheritance(rev: string, key: string, body: {
  branchId: string; expectedRevision: number; reason: string;
}) {
  return revisionSchema.parse(await mutateJson('POST', 'catalog/turnaround-settings/branch/restore', rev, body, key));
}

export async function compareTurnaround(rev: string, branchId: string | undefined, from: number, to: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ from: String(from), to: String(to) });
  if (branchId) params.set('branchId', branchId);
  return comparisonSchema.parse(await getJson('catalog/turnaround-settings/compare?' + params, rev, signal));
}

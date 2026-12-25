import { z } from 'zod';
import { getJson, mutateJson } from '@/features/price-draft-preview/api';

const paymentMethodSchema = z.object({
  code: z.string(),
  label: z.string(),
  enabled: z.boolean(),
  requiresReference: z.boolean(),
});

const taxCategorySchema = z.object({
  code: z.string(),
  label: z.string(),
  active: z.boolean(),
  description: z.string().nullable(),
});

const payloadSchema = z.object({
  currencyCode: z.string(),
  currencyDisplayLabel: z.string().nullable(),
  paymentMethods: z.array(paymentMethodSchema),
  paymentWorkflow: z.object({
    allowSplitPaymentDraft: z.boolean(),
    requireReferenceForNonCash: z.boolean(),
    allowPartialPaymentDraft: z.boolean(),
  }),
  taxCategories: z.array(taxCategorySchema),
  billingWorkflow: z.object({
    estimateMetadata: z.object({
      label:z.string().nullish(), validityDuration:z.number().int().positive().nullish(),
      validityUnit:z.enum(['HOURS','DAYS']).nullish(), prefix:z.string().nullish(),
      numberingNote:z.string().nullish(), optionalContact:z.boolean(),
      terms:z.string().nullish(), footer:z.string().nullish(), printNote:z.string().nullish(),
    }).nullish(),
    estimateNote: z.string().nullable(),
    receiptPrefixLabel: z.string().nullable(),
    allowDraftDiscountReference: z.boolean(),
  }),
  linkedRateCategoryIds: z.array(z.uuid()),
  linkedDiscountDefinitionIds: z.array(z.uuid()),
});

const revisionSchema = z.object({
  id: z.uuid(),
  branchId: z.uuid().nullable(),
  revision: z.number(),
  inherited: z.boolean(),
  branchOverrideAllowed: z.boolean().nullable(),
  parentRevisionId: z.uuid().nullable(),
  settings: payloadSchema.nullable(),
  reason: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
});

const workspaceSchema = z.object({
  branches: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
  referenceOptions: z.array(z.object({
    kind: z.string(), id: z.uuid(), code: z.string(), name: z.string(), active: z.boolean(),
  })),
  effective: z.object({
    source: z.string(),
    branchId: z.uuid().nullable(),
    overrideAllowed: z.boolean(),
    settings: payloadSchema.nullable(),
    organizationHead: revisionSchema.nullable(),
    branchHead: revisionSchema.nullable(),
  }),
  organizationHistory: z.array(revisionSchema),
  branchHistory: z.array(revisionSchema),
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
  unresolvedGates: z.array(z.string()),
});

const comparisonSchema = z.object({
  branchId: z.uuid().nullable(),
  fromRevision: z.number(),
  toRevision: z.number(),
  changes: z.array(z.object({
    field: z.string(), previousValue: z.string().nullable(), nextValue: z.string().nullable(), change: z.string(),
  })),
});

const simulationSchema = z.object({
  operational: z.boolean(),
  source: z.string(),
  currencyCode: z.string().nullable(),
  echoedSampleAmount: z.string().nullable(),
  paymentMethodFound: z.boolean(),
  paymentMethodEnabled: z.boolean(),
  referenceRequired: z.boolean(),
  taxCategoryFound: z.boolean(),
  taxCategoryActive: z.boolean(),
  unresolvedGates: z.array(z.string()),
  notes: z.array(z.string()),
});

export type BillingSettingsPayload = z.infer<typeof payloadSchema>;
export type BillingSettingsWorkspace = z.infer<typeof workspaceSchema>;
export type BillingSimulationResult = z.infer<typeof simulationSchema>;

export async function fetchBillingSettings(rev: string, branchId?: string, signal?: AbortSignal) {
  const q = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return workspaceSchema.parse(await getJson('billing/settings' + q, rev, signal));
}

export async function saveBillingSettingsOrg(rev: string, key: string, body: {
  expectedRevision: number; branchOverrideAllowed: boolean;
  settings: BillingSettingsPayload; reason: string;
}) {
  return revisionSchema.parse(await mutateJson('POST', 'billing/settings/organization', rev, body, key));
}

export async function saveBillingSettingsBranch(rev: string, key: string, body: {
  branchId: string; expectedRevision: number; parentRevisionId: string;
  settings: BillingSettingsPayload; reason: string;
}) {
  return revisionSchema.parse(await mutateJson('POST', 'billing/settings/branch', rev, body, key));
}

export async function restoreBillingSettingsInheritance(rev: string, key: string, body: {
  branchId: string; expectedRevision: number; reason: string;
}) {
  return revisionSchema.parse(await mutateJson('POST', 'billing/settings/branch/restore', rev, body, key));
}

export async function compareBillingSettings(rev: string, branchId: string | undefined, from: number, to: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ from: String(from), to: String(to) });
  if (branchId) params.set('branchId', branchId);
  return comparisonSchema.parse(await getJson('billing/settings/compare?' + params, rev, signal));
}

export async function simulateBillingSettings(rev: string, branchId: string | undefined, body: {
  paymentMethodCode?: string | null; taxCategoryCode?: string | null; sampleAmount?: string | null;
}) {
  const q = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return simulationSchema.parse(await mutateJson('POST', 'billing/settings/simulate' + q, rev, body, crypto.randomUUID()));
}

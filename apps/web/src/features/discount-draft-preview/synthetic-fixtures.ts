import type {
  DiscountAuditItem,
  DiscountBranchOption,
  DiscountEmployeeOption,
  DiscountRestrictionItem,
  DiscountRevisionItem,
  DiscountSummaryItem,
} from './types';

/**
 * Fictional synthetic fixtures ONLY — never real customer limits or approved commercial defaults.
 */
export const SYNTHETIC_BRANCH_A: DiscountBranchOption = {
  id: '00000000-0000-4000-8000-000000000201',
  name: 'Synthetic Branch A',
};
export const SYNTHETIC_BRANCH_B: DiscountBranchOption = {
  id: '00000000-0000-4000-8000-000000000202',
  name: 'Synthetic Branch B',
};
export const SYNTHETIC_EMP_1: DiscountEmployeeOption = {
  membershipId: '00000000-0000-4000-8000-000000000501',
  displayName: 'Synthetic Staff 1',
};

export const SYNTHETIC_DEF_PCT_ID = '00000000-0000-4000-8000-000000000601';
export const SYNTHETIC_DEF_FIX_ID = '00000000-0000-4000-8000-000000000602';

export const SYNTHETIC_DISCOUNT_SUMMARIES: ReadonlyArray<DiscountSummaryItem> = [
  {
    definitionId: SYNTHETIC_DEF_PCT_ID,
    code: 'SYN_PCT',
    kind: 'PERCENTAGE',
    latestName: 'Synthetic Percentage Cap (fixture)',
    active: true,
    latestOrgRevision: 1,
    orgMaxValue: '15.00',
    unit: 'PERCENT',
    overrideMode: 'TIGHTEN_ONLY',
    effectiveFrom: '2027-01-01T00:00:00Z',
    effectiveUntil: '2027-12-31T23:59:59Z',
  },
  {
    definitionId: SYNTHETIC_DEF_FIX_ID,
    code: 'SYN_FIX',
    kind: 'FIXED_AMOUNT',
    latestName: 'Synthetic Fixed Cap (fixture)',
    active: true,
    latestOrgRevision: 1,
    orgMaxValue: '50.0000',
    unit: 'SYN',
    overrideMode: 'LOCKED',
    effectiveFrom: '2027-01-01T00:00:00Z',
    effectiveUntil: null,
  },
];

export const SYNTHETIC_DISCOUNT_REVISIONS: ReadonlyArray<DiscountRevisionItem> = [
  {
    id: '00000000-0000-4000-8000-000000000701',
    definitionId: SYNTHETIC_DEF_PCT_ID,
    code: 'SYN_PCT',
    kind: 'PERCENTAGE',
    branchId: null,
    revision: 1,
    name: 'Synthetic Percentage Cap (fixture)',
    active: true,
    parentRevision: null,
    maxValue: '15.00',
    unit: 'PERCENT',
    overrideMode: 'TIGHTEN_ONLY',
    requiresReason: true,
    requiresApprovalRef: false,
    allowManualEntry: true,
    effectiveFrom: '2027-01-01T00:00:00Z',
    effectiveUntil: '2027-12-31T23:59:59Z',
    eligibleBranches: [SYNTHETIC_BRANCH_A.id],
    reason: 'Initial synthetic baseline',
    createdAt: '2026-12-24T10:00:00Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000702',
    definitionId: SYNTHETIC_DEF_PCT_ID,
    code: 'SYN_PCT',
    kind: 'PERCENTAGE',
    branchId: SYNTHETIC_BRANCH_A.id,
    revision: 1,
    name: 'Synthetic Branch A Tighter Cap',
    active: true,
    parentRevision: '00000000-0000-4000-8000-000000000701',
    maxValue: '10.00',
    unit: 'PERCENT',
    overrideMode: 'LOCKED',
    requiresReason: true,
    requiresApprovalRef: true,
    allowManualEntry: true,
    effectiveFrom: '2027-02-01T00:00:00Z',
    effectiveUntil: '2027-06-30T23:59:59Z',
    eligibleBranches: [],
    reason: 'Synthetic tighter site override',
    createdAt: '2026-12-24T10:05:00Z',
  },
];

export const SYNTHETIC_RESTRICTIONS: ReadonlyArray<DiscountRestrictionItem> = [
  {
    id: '00000000-0000-4000-8000-000000000801',
    membershipId: SYNTHETIC_EMP_1.membershipId,
    employeeName: SYNTHETIC_EMP_1.displayName,
    branchId: SYNTHETIC_BRANCH_A.id,
    definitionId: SYNTHETIC_DEF_PCT_ID,
    operationCode: 'discount.apply',
    fieldName: 'maxValue',
    kind: 'CEILING',
    ceiling: '5.00',
    unit: 'PERCENT',
    items: null,
    validFrom: '2027-01-01T00:00:00Z',
    validUntil: null,
    approvedChangeRef: '00000000-0000-4000-8000-000000000901',
    reason: 'Synthetic employee ceiling',
    revoked: false,
    revokedAt: null,
  },
];

export const SYNTHETIC_AUDIT_LOG: ReadonlyArray<DiscountAuditItem> = [
  {
    id: '00000000-0000-4000-8000-000000001001',
    branchId: null,
    action: 'DISCOUNT_DRAFT_CREATED',
    entityType: 'discount_draft',
    entityId: '00000000-0000-4000-8000-000000000701',
    summary: 'SYN_PCT org rev #1 · max 15.00 PERCENT · TIGHTEN_ONLY',
    createdAt: '2026-12-24T10:00:00Z',
  },
];

import type { PriceDraftRevisionDto } from './types';

/**
 * Fictional, synthetic test fixtures ONLY.
 * Not real pricing, currencies, tax policies, or clinical definition revisions.
 */
export const SYNTHETIC_DEF_REV_ALPHA = '00000000-0000-4000-8000-000000000101';
export const SYNTHETIC_DEF_REV_BETA = '00000000-0000-4000-8000-000000000102';
export const SYNTHETIC_DEF_REV_GAMMA = '00000000-0000-4000-8000-000000000103';
export const SYNTHETIC_BRANCH_ID = '00000000-0000-4000-8000-000000000201';

export const SYNTHETIC_DEFINITION_LABELS: Readonly<Record<string, string>> = {
  [SYNTHETIC_DEF_REV_ALPHA]: 'Synthetic Fixture Item A (non-clinical)',
  [SYNTHETIC_DEF_REV_BETA]: 'Synthetic Fixture Item B (non-clinical)',
  [SYNTHETIC_DEF_REV_GAMMA]: 'Synthetic Fixture Item C (non-clinical)',
};

export const SYNTHETIC_BRANCH_LABELS: Readonly<Record<string, string>> = {
  [SYNTHETIC_BRANCH_ID]: 'Synthetic Sample Site 1',
};

export const SYNTHETIC_ORGANIZATION_PRICE_DRAFT: PriceDraftRevisionDto = {
  id: '00000000-0000-4000-8000-000000000301',
  listId: '00000000-0000-4000-8000-000000000401',
  branchId: null,
  revision: 2,
  reason: 'Synthetic organization baseline proposal (fixture only)',
  proposal: {
    currency: 'SYN',
    effectiveFrom: '2027-01-01T00:00:00Z',
    effectiveUntil: null,
    entries: [
      { definitionRevision: SYNTHETIC_DEF_REV_ALPHA, amount: '125.5000' },
      { definitionRevision: SYNTHETIC_DEF_REV_BETA, amount: '80.00' },
    ],
  },
  createdAt: '2026-12-20T09:15:00Z',
};

export const SYNTHETIC_BRANCH_PRICE_DRAFT: PriceDraftRevisionDto = {
  id: '00000000-0000-4000-8000-000000000302',
  listId: '00000000-0000-4000-8000-000000000402',
  branchId: SYNTHETIC_BRANCH_ID,
  revision: 3,
  reason: 'Synthetic branch draft revision for comparison fixture',
  proposal: {
    currency: 'SYN',
    effectiveFrom: '2027-02-01T00:00:00Z',
    effectiveUntil: '2027-12-31T23:59:59Z',
    entries: [
      { definitionRevision: SYNTHETIC_DEF_REV_ALPHA, amount: '140.0050' },
      { definitionRevision: SYNTHETIC_DEF_REV_GAMMA, amount: '45.1250' },
    ],
  },
  createdAt: '2026-12-20T11:45:00Z',
};

export const SYNTHETIC_PRICE_DRAFT_FIXTURES = {
  organizationRevision: SYNTHETIC_ORGANIZATION_PRICE_DRAFT,
  branchRevision: SYNTHETIC_BRANCH_PRICE_DRAFT,
  definitionLabels: SYNTHETIC_DEFINITION_LABELS,
  branchLabels: SYNTHETIC_BRANCH_LABELS,
} as const;

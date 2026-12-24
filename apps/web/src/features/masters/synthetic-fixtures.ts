import type {
  MasterAreaId,
  MasterAreaSummary,
  MastersContextSummary,
} from './types';

/**
 * Fictional, synthetic test fixtures ONLY.
 * Illustrates all eleven ADR-33 Master areas including restricted/draft/blocked states.
 * Never wired into the live application shell, navigation, or production defaults.
 */
export const SYNTHETIC_MASTERS_CONTEXT: MastersContextSummary = {
  organizationId: '00000000-0000-4000-8000-000000009001',
  organizationName: 'Synthetic Diagnostics Laboratory',
  branchId: '00000000-0000-4000-8000-000000009101',
  branchName: 'Synthetic Site 1',
  contextRevision: '00000000-0000-4000-8000-000000009201',
  authorityVersion: 14,
  policyRevision: 'syn-pol-4',
};

export const ALL_MASTER_AREA_IDS: ReadonlyArray<MasterAreaId> = [
  'departments',
  'tests',
  'parameters',
  'specimens',
  'packages',
  'turnaround-time',
  'rates',
  'billing-settings',
  'doctors',
  'report-templates',
  'roles-permissions',
];

export const SYNTHETIC_MASTER_AREAS: ReadonlyArray<MasterAreaSummary> = [
  {
    areaId: 'departments',
    scope: 'ORGANIZATION',
    lifecycle: 'ACTIVE',
    recordCount: 4,
    metadata: {
      revisionLabel: 'v2',
      effectiveFrom: '2026-12-01T00:00:00Z',
      effectiveUntil: null,
      policyRevision: 'syn-pol-4',
      authorityVersion: 14,
      overrideStatus: 'NONE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'EDIT', available: true },
      { action: 'RETIRE', available: false, blockedReason: 'DISABLED_BY_GATE' },
    ],
  },
  {
    areaId: 'tests',
    scope: 'ORGANIZATION',
    lifecycle: 'DRAFT',
    recordCount: 7,
    isDraftOnly: true,
    metadata: {
      revisionLabel: 'draft rev 3',
      effectiveFrom: null,
      effectiveUntil: null,
      policyRevision: 'syn-pol-4',
      authorityVersion: 14,
      overrideStatus: 'LOCKED',
      lockedReason: 'ENGINE_UNVALIDATED',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'EDIT', available: true },
      { action: 'REVIEW', available: false, blockedReason: 'DISABLED_BY_GATE' },
      { action: 'PUBLISH', available: false, blockedReason: 'ENGINE_UNVALIDATED' },
      { action: 'ACTIVATE', available: false, blockedReason: 'PENDING_APPROVAL' },
    ],
  },
  {
    areaId: 'parameters',
    scope: 'ORGANIZATION',
    lifecycle: 'NOT_CONFIGURED',
    recordCount: 0,
    blockedReason: 'MISSING_CUSTOMER_VALUE',
    metadata: {
      revisionLabel: null,
      effectiveFrom: null,
      effectiveUntil: null,
      overrideStatus: 'NONE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'EDIT', available: false, blockedReason: 'ENGINE_UNVALIDATED' },
      { action: 'PUBLISH', available: false, blockedReason: 'ENGINE_UNVALIDATED' },
    ],
  },
  {
    areaId: 'specimens',
    scope: 'ORGANIZATION',
    lifecycle: 'DRAFT',
    recordCount: 2,
    isDraftOnly: true,
    metadata: {
      revisionLabel: 'draft rev 1',
      effectiveFrom: null,
      effectiveUntil: null,
      overrideStatus: 'NONE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'EDIT', available: false, blockedReason: 'UNSUPPORTED_OPTION' },
    ],
  },
  {
    areaId: 'packages',
    scope: 'ORGANIZATION',
    lifecycle: 'NOT_CONFIGURED',
    recordCount: null,
    metadata: {
      overrideStatus: 'LOCKED',
      lockedReason: 'DISABLED_BY_GATE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: false, blockedReason: 'MISSING_PERMISSION' },
      { action: 'PUBLISH', available: false, blockedReason: 'DISABLED_BY_GATE' },
    ],
  },
  {
    areaId: 'turnaround-time',
    scope: 'ORGANIZATION_AND_BRANCH',
    lifecycle: 'PENDING_REVIEW',
    recordCount: 1,
    metadata: {
      revisionLabel: 'proposal 1',
      effectiveFrom: '2027-01-01T00:00:00Z',
      effectiveUntil: null,
      inheritedFrom: 'Organization default',
      overrideStatus: 'PERMITTED',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'ACTIVATE', available: false, blockedReason: 'PENDING_APPROVAL' },
    ],
  },
  {
    areaId: 'rates',
    scope: 'ORGANIZATION_AND_BRANCH',
    lifecycle: 'RESTRICTED',
    recordCount: null,
    blockedReason: 'DISABLED_BY_GATE',
    metadata: {
      overrideStatus: 'LOCKED',
      lockedReason: 'POLICY_UNAVAILABLE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: false, blockedReason: 'MISSING_PERMISSION' },
      { action: 'EDIT', available: false, blockedReason: 'MISSING_PERMISSION' },
      { action: 'PUBLISH', available: false, blockedReason: 'DISABLED_BY_GATE' },
    ],
  },
  {
    areaId: 'billing-settings',
    scope: 'ORGANIZATION_AND_BRANCH',
    lifecycle: 'RESTRICTED',
    recordCount: null,
    blockedReason: 'POLICY_UNAVAILABLE',
    metadata: {
      overrideStatus: 'LOCKED',
      lockedReason: 'POLICY_UNAVAILABLE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: false, blockedReason: 'MISSING_PERMISSION' },
      { action: 'EDIT', available: false, blockedReason: 'POLICY_UNAVAILABLE' },
    ],
  },
  {
    areaId: 'doctors',
    scope: 'ORGANIZATION',
    lifecycle: 'ACTIVE',
    recordCount: 3,
    metadata: {
      revisionLabel: 'directory',
      overrideStatus: 'NONE',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'EDIT', available: true },
    ],
  },
  {
    areaId: 'report-templates',
    scope: 'ORGANIZATION_AND_BRANCH',
    lifecycle: 'SCHEDULED',
    recordCount: 2,
    metadata: {
      revisionLabel: 'template rev 2',
      effectiveFrom: '2027-02-01T00:00:00Z',
      effectiveUntil: '2027-12-31T23:59:59Z',
      inheritedFrom: 'Organization default',
      overrideStatus: 'PERMITTED',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'ACTIVATE', available: false, blockedReason: 'PENDING_APPROVAL' },
    ],
  },
  {
    areaId: 'roles-permissions',
    scope: 'ORGANIZATION_AND_BRANCH',
    lifecycle: 'ACTIVE',
    recordCount: 5,
    metadata: {
      revisionLabel: 'role rev 9',
      authorityVersion: 14,
      overrideStatus: 'LOCKED',
      lockedReason: 'SCOPE_MISMATCH',
      isSyntheticFixture: true,
    },
    actions: [
      { action: 'READ', available: true },
      { action: 'EDIT', available: false, blockedReason: 'SCOPE_MISMATCH' },
    ],
  },
];

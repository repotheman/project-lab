import type {
  AvailableTestRevisionOption,
  PackageRevisionDetailItem,
  PackageSummaryItem,
} from './types';

/** Fictional synthetic fixtures ONLY — never real clinical tests or commercial prices. */
export const SYNTHETIC_TEST_A: AvailableTestRevisionOption = {
  testId: '00000000-0000-4000-8000-000000001101',
  testCode: 'SYN_A',
  testName: 'Synthetic Assay A',
  departmentName: 'Synthetic Dept 1',
  definitionRevision: '00000000-0000-4000-8000-000000001201',
  clinicalRevision: 1,
  parameterCount: 3,
  specimenCount: 1,
};
export const SYNTHETIC_TEST_A_V2: AvailableTestRevisionOption = {
  ...SYNTHETIC_TEST_A,
  definitionRevision: '00000000-0000-4000-8000-000000001202',
  clinicalRevision: 2,
};
export const SYNTHETIC_TEST_B: AvailableTestRevisionOption = {
  testId: '00000000-0000-4000-8000-000000001102',
  testCode: 'SYN_B',
  testName: 'Synthetic Assay B',
  departmentName: 'Synthetic Dept 2',
  definitionRevision: '00000000-0000-4000-8000-000000001203',
  clinicalRevision: 1,
  parameterCount: 1,
  specimenCount: 1,
};
export const SYNTHETIC_TEST_C: AvailableTestRevisionOption = {
  testId: '00000000-0000-4000-8000-000000001103',
  testCode: 'SYN_C',
  testName: 'Synthetic Assay C',
  departmentName: 'Synthetic Dept 2',
  definitionRevision: '00000000-0000-4000-8000-000000001204',
  clinicalRevision: 1,
  parameterCount: 2,
  specimenCount: 1,
};

export const SYNTHETIC_AVAILABLE_TESTS: ReadonlyArray<AvailableTestRevisionOption> = [
  SYNTHETIC_TEST_A,
  SYNTHETIC_TEST_A_V2,
  SYNTHETIC_TEST_B,
  SYNTHETIC_TEST_C,
];

export const SYNTHETIC_PACKAGE_SUMMARIES: ReadonlyArray<PackageSummaryItem> = [
  {
    groupId: '00000000-0000-4000-8000-000000002101',
    kind: 'PACKAGE',
    code: 'SYN_PKG_1',
    name: 'Synthetic Bundle One',
    description: 'Fictional package fixture',
    active: true,
    version: 0,
    latestRevision: 1,
    componentCount: 2,
    latestRevisionId: '00000000-0000-4000-8000-000000002201',
  },
];

export const SYNTHETIC_PACKAGE_HISTORY: ReadonlyArray<PackageRevisionDetailItem> = [
  {
    revisionId: '00000000-0000-4000-8000-000000002201',
    groupId: '00000000-0000-4000-8000-000000002101',
    kind: 'PACKAGE',
    code: 'SYN_PKG_1',
    name: 'Synthetic Bundle One',
    description: 'Fictional package fixture',
    active: true,
    revision: 1,
    reason: 'Initial synthetic bundle',
    createdAt: '2026-12-24T10:00:00Z',
    components: [SYNTHETIC_TEST_A, SYNTHETIC_TEST_B],
    proposedPrices: [
      {
        priceRevisionId: '00000000-0000-4000-8000-000000002301',
        listCode: 'SYN_ORG',
        listName: 'Synthetic Org Default',
        branchId: null,
        categoryKind: 'CUSTOMER',
        currency: 'SYN',
        amount: '250.0000',
        effectiveFrom: '2027-01-01T00:00:00Z',
        effectiveUntil: null,
      },
    ],
    overlapWarnings: [],
  },
];

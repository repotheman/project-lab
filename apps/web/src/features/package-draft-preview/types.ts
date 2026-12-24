/**
 * Isolated props-only DTO mirrors for Package and Profile Master draft workflows (V30/V31/V32).
 * Zero direct API calls, zero live billing/price resolution, zero clinical activation controls.
 */

export type CompositionKind = 'PACKAGE' | 'PROFILE';
export type ComponentChangeKind = 'ADDED' | 'REMOVED' | 'REVISION_CHANGED' | 'REORDERED' | 'UNCHANGED';

export interface AvailableTestRevisionOption {
  testId: string;
  testCode: string;
  testName: string;
  departmentName: string;
  definitionRevision: string;
  clinicalRevision: number;
  parameterCount: number;
  specimenCount: number;
}

export interface PackageSummaryItem {
  groupId: string;
  kind: CompositionKind;
  code: string;
  name: string;
  description: string | null;
  active: boolean;
  version: number;
  latestRevision: number;
  componentCount: number;
  latestRevisionId: string;
}

export interface ProposedPackagePriceItem {
  priceRevisionId: string;
  listCode: string;
  listName: string;
  branchId: string | null;
  categoryKind: 'CUSTOMER' | 'CORPORATE';
  currency: string;
  amount: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
}

export interface PackageRevisionDetailItem {
  revisionId: string;
  groupId: string;
  kind: CompositionKind;
  code: string;
  name: string;
  description: string | null;
  active: boolean;
  revision: number;
  reason: string;
  createdAt: string;
  components: ReadonlyArray<AvailableTestRevisionOption>;
  proposedPrices: ReadonlyArray<ProposedPackagePriceItem>;
  overlapWarnings: ReadonlyArray<{ testCode: string; issues: ReadonlyArray<string> }>;
}

export interface PackageComponentDiffRow {
  testId: string;
  testCode: string;
  testName: string;
  previousRevision: string | null;
  nextRevision: string | null;
  previousOrdinal: number | null;
  nextOrdinal: number | null;
  change: ComponentChangeKind;
}

export interface PackageSaveResult {
  ok: boolean;
  message: string;
}

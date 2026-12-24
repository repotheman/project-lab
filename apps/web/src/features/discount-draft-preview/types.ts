/**
 * Isolated props-only DTO mirrors for Discount Master draft workflows (V32 / DiscountMasterData).
 * No live HTTP calls, no tax/stacking/rounding calculations, no runtime billing access.
 */

export type DiscountKind = 'PERCENTAGE' | 'FIXED_AMOUNT';
export type OverrideMode = 'LOCKED' | 'TIGHTEN_ONLY' | 'BOUNDED_REPLACEMENT';
export type RestrictionKind = 'CEILING' | 'SUBSET' | 'ADD_CHECKS';

export interface DiscountBranchOption {
  id: string;
  name: string;
}

export interface DiscountEmployeeOption {
  membershipId: string;
  displayName: string;
}

export interface DiscountSummaryItem {
  definitionId: string;
  code: string;
  kind: DiscountKind;
  latestName: string;
  active: boolean;
  latestOrgRevision: number;
  orgMaxValue: string;
  maxOverrideValue?: string | null;
  unit: string;
  overrideMode: OverrideMode;
  effectiveFrom: string;
  effectiveUntil: string | null;
}

export interface DiscountRevisionItem {
  id: string;
  definitionId: string;
  code: string;
  kind: DiscountKind;
  branchId: string | null;
  revision: number;
  name: string;
  active: boolean;
  parentRevision: string | null;
  maxValue: string;
  maxOverrideValue?: string | null;
  unit: string;
  overrideMode: OverrideMode;
  requiresReason: boolean;
  requiresApprovalRef: boolean;
  allowManualEntry: boolean;
  effectiveFrom: string;
  effectiveUntil: string | null;
  eligibleBranches: ReadonlyArray<string>;
  reason: string;
  createdAt: string;
}

export interface DiscountRestrictionItem {
  id: string;
  membershipId: string;
  employeeName: string;
  branchId: string | null;
  definitionId: string;
  operationCode: string;
  fieldName: 'maxValue' | 'entryModes' | 'requiredChecks';
  kind: RestrictionKind;
  ceiling: string | null;
  unit: string | null;
  items: ReadonlyArray<string> | null;
  validFrom: string;
  validUntil: string | null;
  approvedChangeRef: string;
  reason: string;
  revoked: boolean;
  revokedAt: string | null;
}

export interface DiscountAuditItem {
  id: string;
  branchId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface DiscountSaveResult {
  ok: boolean;
  message: string;
}

export interface EffectiveDiscountPreviewResult {
  ok: boolean;
  error?: string;
  inheritanceStatus?: 'INHERITED' | 'OVERRIDDEN';
  overrideMode?: OverrideMode;
  maxValue?: string;
  unit?: string;
  entryModes?: string[];
  requiredChecks?: string[];
  appliedRestrictionIds?: string[];
}

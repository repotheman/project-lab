/**
 * Read-only presentation contracts for the ADR-33 centralized Masters workspace.
 * Pure display types: never perform authorization, formula evaluation, clinical
 * interpretation, or pricing/tax calculations client-side.
 */

export type MasterAreaId =
  | 'departments'
  | 'tests'
  | 'parameters'
  | 'specimens'
  | 'packages'
  | 'rates'
  | 'billing-settings'
  | 'turnaround-time'
  | 'doctors'
  | 'report-templates'
  | 'roles-permissions';

export type MasterGroupId =
  | 'clinical'
  | 'commercial'
  | 'operations'
  | 'governance';

export type MasterScopeKind =
  | 'ORGANIZATION'
  | 'BRANCH'
  | 'ORGANIZATION_AND_BRANCH';

export type MasterLifecycleState =
  | 'NOT_CONFIGURED'
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'SCHEDULED'
  | 'ACTIVE'
  | 'RETIRED'
  | 'RESTRICTED'
  | 'UNAVAILABLE';

export type MasterActionKind =
  | 'READ'
  | 'EDIT'
  | 'REVIEW'
  | 'PUBLISH'
  | 'ACTIVATE'
  | 'RETIRE';

export type MasterBlockedReasonCode =
  | 'MISSING_PERMISSION'
  | 'MISSING_CUSTOMER_VALUE'
  | 'UNSUPPORTED_OPTION'
  | 'ENGINE_UNVALIDATED'
  | 'PENDING_APPROVAL'
  | 'POLICY_UNAVAILABLE'
  | 'SCOPE_MISMATCH'
  | 'CONTEXT_STALE'
  | 'DISABLED_BY_GATE';

export type MasterOverrideStatus = 'NONE' | 'PERMITTED' | 'LOCKED';

export interface MasterGroupDefinition {
  id: MasterGroupId;
  label: string;
  description: string;
}

export interface MasterAreaDefinition {
  id: MasterAreaId;
  group: MasterGroupId;
  title: string;
  summary: string;
  defaultScope: MasterScopeKind;
  searchTerms: ReadonlyArray<string>;
}

export interface MasterActionAvailability {
  action: MasterActionKind;
  available: boolean;
  blockedReason?: MasterBlockedReasonCode | (string & {}) | null;
}

export interface MasterRevisionMetadata {
  revisionLabel?: string | null;
  /** RFC 3339 timestamp when supplied by the server. */
  effectiveFrom?: string | null;
  /** RFC 3339 timestamp when supplied; null represents open-ended. */
  effectiveUntil?: string | null;
  policyRevision?: string | number | null;
  authorityVersion?: number | null;
  inheritedFrom?: string | null;
  overrideStatus?: MasterOverrideStatus | null;
  lockedReason?: MasterBlockedReasonCode | (string & {}) | null;
  isSyntheticFixture?: boolean;
}

export interface MasterAreaSummary {
  areaId: MasterAreaId;
  scope: MasterScopeKind;
  lifecycle: MasterLifecycleState;
  /** Non-negative count when supplied; null/undefined renders as Unavailable (distinct from 0). */
  recordCount?: number | null;
  metadata?: MasterRevisionMetadata | null;
  /** Server-reported action availability; never inferred client-side. */
  actions?: ReadonlyArray<MasterActionAvailability>;
  blockedReason?: MasterBlockedReasonCode | (string & {}) | null;
  /** Persistent draft warning marker for unpublished configuration areas. */
  isDraftOnly?: boolean;
}

export interface ResolvedMasterArea {
  definition: MasterAreaDefinition;
  scope: MasterScopeKind;
  lifecycle: MasterLifecycleState;
  recordCount: number | null;
  metadata: MasterRevisionMetadata | null;
  actions: ReadonlyArray<MasterActionAvailability>;
  blockedReason: MasterBlockedReasonCode | (string & {}) | null;
  isDraftOnly: boolean;
  hasSummaryData: boolean;
}

export interface MastersContextSummary {
  organizationId: string;
  organizationName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  contextRevision: string;
  authorityVersion?: number | null;
  policyRevision?: string | number | null;
}

export type MastersStatus = 'idle' | 'loading' | 'ready' | 'denied' | 'error' | 'stale';

export type MastersViewState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'denied'
  | 'error'
  | 'stale'
  | 'unavailable';

export interface MastersErrorInfo {
  status?: number;
  code?: string;
  /** Never rendered directly in the UI; predefined messages are selected from status/code. */
  message?: string;
}

export interface ControlledSelectionState {
  scopeKey: string;
  propAreaId: MasterAreaId | null | undefined;
  stale: boolean;
}

export interface MastersWorkspaceProps {
  /** Lifecycle status supplied by parent/query layer. */
  status?: MastersStatus;
  /** Active tenant/branch/context metadata supplied by parent. */
  context?: MastersContextSummary | null;
  /** Expected context revision; mismatch marks workspace stale and hides data. */
  expectedContextRevision?: string | null;
  /** Expected authority version; mismatch marks workspace stale and hides data. */
  expectedAuthorityVersion?: number | null;
  /** Expected policy revision; mismatch marks workspace stale and hides data. */
  expectedPolicyRevision?: string | number | null;
  /** Explicit allowlist of Master area IDs authorized for this viewer. */
  allowedAreaIds?: ReadonlyArray<string>;
  /** Parent-supplied summaries; entries outside allowedAreaIds are silently excluded. */
  areas?: ReadonlyArray<MasterAreaSummary>;
  /** Currently selected area ID (controlled when provided). */
  selectedAreaId?: MasterAreaId | null;
  /**
   * Optional scope key (from `computeScopeKey` or the second `onSelectArea` argument)
   * binding controlled `selectedAreaId` to the exact context that supplied it.
   * When provided, any mismatch hides the selection on the very first render (including SSR).
   */
  selectedAreaScopeKey?: string | null;
  /** Selection callback emitting the selected allowlisted area ID (or null when cleared) and its scope key. */
  onSelectArea?: (areaId: MasterAreaId | null, scopeKey: string) => void;
  /** Optional refresh callback for error/stale/unavailable states. */
  onRefresh?: () => void;
  /** Optional safe error descriptor; arbitrary message text is never rendered. */
  error?: MastersErrorInfo | null;
  /** Optional heading override. */
  heading?: string;
  /** Marks the entire view as displaying synthetic test fixtures (never production data). */
  showSyntheticNotice?: boolean;
}

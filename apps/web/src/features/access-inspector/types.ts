/**
 * Read-only TypeScript contracts for the server's Decision projection
 * (AUTHORIZATION_CONTRACTS.md §4). Presentation-only; never compute grants client-side.
 */

export type EffectiveOutcome = 'ALLOW' | 'DENY' | 'NEEDS_CONTEXT';

export type DecisionTargetScope = 'ORGANIZATION' | 'BRANCH';

export type ReasonCode =
  | 'NO_GRANT'
  | 'EXPLICIT_DENY'
  | 'INVALID_SCOPE'
  | 'LIMIT_EXCEEDED'
  | 'MANDATE_REQUIRED'
  | 'FRESH_MFA_REQUIRED'
  | 'INDEPENDENT_REVIEW_REQUIRED'
  | 'QUALIFICATION_REQUIRED'
  | 'POLICY_UNAVAILABLE';

export type SourceKind =
  | 'ROLE'
  | 'DIRECT_GRANT'
  | 'RESTRICTION'
  | 'MANDATE'
  | 'GOVERNANCE'
  | 'POLICY'
  | 'QUALIFICATION'
  | 'REDACTED';

export interface SourceReference {
  /** Opaque source identifier when permitted; omitted when redacted. */
  id?: string | null;
  kind: SourceKind | (string & {});
  /** Human-readable role, rule, or mandate label when permitted; omitted when redacted. */
  label?: string | null;
  scope?: DecisionTargetScope | null;
  branchName?: string | null;
  /** Explicit server redaction marker for sources outside the viewer's inspection authority. */
  redacted?: boolean;
  /** Server-supplied ISO-8601 expiry instant for this source, when time-bound. */
  validUntil?: string | null;
}

export interface EffectiveBound {
  /** Domain attribute or limit name (e.g., maxDiscountPercent, maxAmount, allowedMethods). */
  key: string;
  label?: string | null;
  /** Formatted server value or allowed set summary; missing/null renders as unavailable. */
  value?: string | null;
  unit?: string | null;
  sourceKind?: SourceKind | (string & {}) | null;
  inheritedFrom?: string | null;
}

export interface RequiredCheck {
  code: string;
  label?: string | null;
  /** Outcome reported by server for this prerequisite check. */
  status: 'SATISFIED' | 'MISSING' | 'BLOCKED' | 'NEEDS_CONTEXT' | (string & {});
  detail?: string | null;
}

export interface EffectiveAccessDecision {
  operation: string;
  targetScope: DecisionTargetScope;
  exercise: EffectiveOutcome;
  assignment: EffectiveOutcome;
  reasonCodes: ReadonlyArray<ReasonCode | (string & {})>;
  sourceRefs: ReadonlyArray<SourceReference>;
  effectiveBounds: ReadonlyArray<EffectiveBound>;
  requiredChecks: ReadonlyArray<RequiredCheck>;
  authorityVersion: number;
  policyRevision?: string | number | null;
  validUntil?: string | null;
}

export interface InspectorContextSummary {
  organizationName?: string | null;
  branchName?: string | null;
  subjectLabel?: string | null;
}

export type InspectorStatus = 'idle' | 'loading' | 'ready' | 'error' | 'stale';

export type InspectorViewState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'error'
  | 'stale'
  | 'expired'
  | 'unavailable';

export interface InspectorErrorInfo {
  status?: number;
  code?: string;
  /** Never rendered directly in the UI; predefined messages are selected from status/code. */
  message?: string;
}

export interface EffectiveAccessInspectorProps {
  /** Current server-supplied Decision projection, or null/undefined when absent. */
  decision?: EffectiveAccessDecision | null;
  /** Explicit lifecycle state controlled by the caller/query layer. */
  status?: InspectorStatus;
  /** Optional safe context labels (never credentials, tokens, or PHI). */
  context?: InspectorContextSummary;
  /** Optional error info from the query layer; arbitrary message text is never displayed. */
  error?: InspectorErrorInfo | null;
  /** Optional current authority version from session; mismatch marks decision stale. */
  expectedAuthorityVersion?: number | null;
  /** Optional current policy revision from session/context; mismatch marks decision stale. */
  expectedPolicyRevision?: string | number | null;
  /** Optional callback to refresh a stale, expired, or failed projection. */
  onRefresh?: () => void;
  /** Optional heading label override for embedding inside Administration tabs. */
  heading?: string;
}

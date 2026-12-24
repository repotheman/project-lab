import type {
  EffectiveAccessDecision,
  EffectiveOutcome,
  InspectorErrorInfo,
  InspectorStatus,
  InspectorViewState,
  RequiredCheck,
  SourceReference,
} from './types';

export interface OutcomeDisplay {
  label: string;
  icon: string;
  summary: string;
  badgeClass: string;
  panelClass: string;
}

const OUTCOME_MAP: Record<EffectiveOutcome, OutcomeDisplay> = {
  ALLOW: {
    label: 'Allowed',
    icon: '✓',
    summary: 'Server permits this action under the checked context and current authority version.',
    badgeClass: 'border-success/40 bg-emerald-50 text-success',
    panelClass: 'border-success/40 bg-card',
  },
  DENY: {
    label: 'Denied',
    icon: '✕',
    summary: 'Server blocks this action. Inspect reason codes, restrictions, and missing checks below.',
    badgeClass: 'border-destructive/40 bg-red-50 text-destructive',
    panelClass: 'border-destructive/40 bg-card',
  },
  NEEDS_CONTEXT: {
    label: 'Needs transaction details',
    icon: '!',
    summary:
      'Neither granted nor approved yet. Transaction inputs, bounds, or live context are required before evaluation.',
    badgeClass: 'border-amber-700/40 bg-amber-50 text-[#92400E]',
    panelClass: 'border-amber-700/40 bg-card',
  },
};

export function describeOutcome(outcome: EffectiveOutcome | null | undefined): OutcomeDisplay {
  if (!outcome || !(outcome in OUTCOME_MAP)) {
    return {
      label: 'Unavailable',
      icon: '?',
      summary: 'No valid server decision is available for this capability.',
      badgeClass: 'border-border bg-background text-muted-foreground',
      panelClass: 'border-border bg-card',
    };
  }
  return OUTCOME_MAP[outcome];
}

const REASON_LABELS: Record<string, string> = {
  NO_GRANT: 'No live grant covers this operation and scope.',
  EXPLICIT_DENY: 'Blocked by an explicit organization or branch restriction.',
  INVALID_SCOPE: 'Requested scope is incompatible with this operation or target.',
  LIMIT_EXCEEDED: 'Requested value exceeds an applicable grant, restriction, mandate, or policy bound.',
  MANDATE_REQUIRED: 'Requires an active delegation mandate covering this target, code, branch, and limit.',
  FRESH_MFA_REQUIRED: 'Requires recent multi-factor authentication verification.',
  INDEPENDENT_REVIEW_REQUIRED: 'Requires independent reviewer or custodian approval before taking effect.',
  QUALIFICATION_REQUIRED: 'Requires current, verified clinical qualifications for this discipline and site.',
  POLICY_UNAVAILABLE: 'Required domain policy is missing, expired, or ambiguous; operation fails closed.',
};

export function describeReasonCode(code: string): string {
  return REASON_LABELS[code] ?? 'Blocked or constrained by server authorization policy.';
}

const SOURCE_KIND_LABELS: Record<string, string> = {
  ROLE: 'Role',
  DIRECT_GRANT: 'Direct grant',
  RESTRICTION: 'Restriction',
  MANDATE: 'Delegation mandate',
  GOVERNANCE: 'Governance',
  POLICY: 'Domain policy',
  QUALIFICATION: 'Qualification',
  REDACTED: 'Redacted source',
};

export function describeSourceKind(kind: string): string {
  return SOURCE_KIND_LABELS[kind] ?? kind;
}

export function isSourceRedacted(source: SourceReference): boolean {
  return source.redacted === true || source.kind === 'REDACTED' || !source.label?.trim();
}

export function describeCheckStatus(status: RequiredCheck['status']): {
  label: string;
  icon: string;
  toneClass: string;
} {
  switch (status) {
    case 'SATISFIED':
      return { label: 'Satisfied', icon: '✓', toneClass: 'text-success' };
    case 'NEEDS_CONTEXT':
      return { label: 'Needs context', icon: '!', toneClass: 'text-[#92400E]' };
    case 'MISSING':
    case 'BLOCKED':
      return { label: status === 'MISSING' ? 'Missing' : 'Blocked', icon: '✕', toneClass: 'text-destructive' };
    default:
      return { label: 'Unavailable', icon: '?', toneClass: 'text-muted-foreground' };
  }
}

const ISO_INSTANT_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export interface ParsedTimestamp {
  supplied: boolean;
  valid: boolean;
  epochMs: number | null;
  formatted: string;
}

export function parseServerTimestamp(raw: string | null | undefined): ParsedTimestamp {
  if (raw === null || raw === undefined) {
    return { supplied: false, valid: false, epochMs: null, formatted: 'Not provided' };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { supplied: true, valid: false, epochMs: null, formatted: 'Unavailable' };
  }
  const match = ISO_INSTANT_REGEX.exec(trimmed);
  if (!match) {
    return { supplied: true, valid: false, epochMs: null, formatted: 'Unavailable' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offHour = match[9] ? Number(match[9]) : 0;
  const offMin = match[10] ? Number(match[10]) : 0;
  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offHour > 23 ||
    offMin > 59
  ) {
    return { supplied: true, valid: false, epochMs: null, formatted: 'Unavailable' };
  }
  const epochMs = Date.parse(trimmed);
  if (!Number.isFinite(epochMs)) {
    return { supplied: true, valid: false, epochMs: null, formatted: 'Unavailable' };
  }
  return {
    supplied: true,
    valid: true,
    epochMs,
    formatted: new Date(epochMs).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC'),
  };
}

export function formatServerTimestamp(raw: string | null | undefined): string {
  return parseServerTimestamp(raw).formatted;
}

const SAFE_ERROR_CODES: Record<string, string> = {
  STALE: 'Authority state or policy revision changed. Refresh to load the current projection.',
  EXPIRED: 'This effective-access projection has expired. Refresh to load a live decision.',
  CONFLICT: 'Authority state or context revision changed. Refresh to load the current projection.',
  ACCESS_DENIED: 'Access denied. You are not permitted to inspect effective access for this target.',
  INVALID_SCOPE: 'Invalid inspection scope. Check selected branch and target context.',
  POLICY_UNAVAILABLE: 'Required policy is unavailable; effective access cannot be evaluated.',
};

/**
 * Returns only predefined safe user-facing messages.
 * Never renders arbitrary `error.message` strings from backend responses.
 */
export function formatErrorSummary(error: InspectorErrorInfo | null | undefined): string {
  if (!error) return 'Effective-access decision is unavailable. Try again.';
  if (error.code && error.code in SAFE_ERROR_CODES) {
    return SAFE_ERROR_CODES[error.code];
  }
  switch (error.status) {
    case 401:
      return 'Session expired or invalid. Sign in again to inspect access.';
    case 403:
      return 'Access denied. You are not permitted to inspect effective access for this target.';
    case 404:
      return 'Target or scope is unavailable in the selected context.';
    case 409:
      return 'Authority state or context revision changed. Refresh to load the current projection.';
    case 422:
      return 'Invalid inspection criteria. Check selected branch, operation, or attributes.';
    case 423:
      return 'Workstation is locked. Unlock your session to continue.';
    case 429:
      return 'Too many inspection requests. Wait briefly before trying again.';
    case 503:
      return 'Authorization service is temporarily unavailable. Try again shortly.';
    default:
      return 'Unable to retrieve the server effective-access decision. Try again.';
  }
}

export function decisionKey(decision: EffectiveAccessDecision | null | undefined): string | null {
  if (!decision) return null;
  return `${decision.operation}:${decision.targetScope}:${decision.authorityVersion}:${String(decision.policyRevision ?? '')}:${decision.validUntil ?? ''}`;
}

export function resolveInspectorViewState({
  status,
  decision,
  expectedAuthorityVersion,
  expectedPolicyRevision,
  nowMs,
}: {
  status?: InspectorStatus;
  decision?: EffectiveAccessDecision | null;
  expectedAuthorityVersion?: number | null;
  expectedPolicyRevision?: string | number | null;
  nowMs: number;
}): InspectorViewState {
  if (status === 'loading') return 'loading';
  if (status === 'error') return 'error';
  if (status === 'stale') return 'stale';
  if (status === 'idle' || (!status && !decision)) return 'idle';
  if (status !== 'ready' || !decision) return 'unavailable';

  if (expectedAuthorityVersion != null && decision.authorityVersion !== expectedAuthorityVersion) {
    return 'stale';
  }
  if (
    expectedPolicyRevision != null &&
    String(decision.policyRevision ?? '') !== String(expectedPolicyRevision)
  ) {
    return 'stale';
  }

  const parsedExpiry = parseServerTimestamp(decision.validUntil);
  if (parsedExpiry.supplied && !parsedExpiry.valid) {
    return 'unavailable';
  }
  if (parsedExpiry.valid && parsedExpiry.epochMs !== null && parsedExpiry.epochMs <= nowMs) {
    return 'expired';
  }

  return 'ready';
}

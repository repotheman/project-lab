import {
  MASTER_AREA_BY_ID,
  MASTER_GROUPS,
  MASTER_GROUP_BY_ID,
} from './catalog';
import type {
  ControlledSelectionState,
  MasterActionKind,
  MasterAreaId,
  MasterAreaSummary,
  MasterGroupDefinition,
  MasterLifecycleState,
  MasterOverrideStatus,
  MasterScopeKind,
  MastersContextSummary,
  MastersErrorInfo,
  MastersStatus,
  MastersViewState,
  ResolvedMasterArea,
} from './types';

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

export function formatMastersTimestamp(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return 'Open-ended';
  const trimmed = raw.trim();
  if (trimmed === '') return 'Unavailable';
  const match = ISO_INSTANT_REGEX.exec(trimmed);
  if (!match) return 'Unavailable';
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
    return 'Unavailable';
  }
  const epoch = Date.parse(trimmed);
  if (!Number.isFinite(epoch)) return 'Unavailable';
  return new Date(epoch).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export function formatRecordCount(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isInteger(count) || count < 0) {
    return 'Unavailable';
  }
  return String(count);
}

export function describeScope(scope: MasterScopeKind): { label: string; icon: string } {
  switch (scope) {
    case 'ORGANIZATION':
      return { label: 'Organization scope', icon: '◎' };
    case 'BRANCH':
      return { label: 'Branch scope', icon: '◆' };
    case 'ORGANIZATION_AND_BRANCH':
      return { label: 'Organization + branch override', icon: '⇄' };
  }
}

export function describeLifecycle(state: MasterLifecycleState): {
  label: string;
  icon: string;
  badgeClass: string;
} {
  switch (state) {
    case 'ACTIVE':
      return {
        label: 'Active',
        icon: '✓',
        badgeClass: 'border-success/40 bg-emerald-50 text-success',
      };
    case 'APPROVED':
      return {
        label: 'Approved',
        icon: '✓',
        badgeClass: 'border-success/40 bg-emerald-50 text-success',
      };
    case 'SCHEDULED':
      return {
        label: 'Scheduled',
        icon: '◷',
        badgeClass: 'border-primary/40 bg-sky-50 text-primary',
      };
    case 'DRAFT':
      return {
        label: 'Draft',
        icon: '!',
        badgeClass: 'border-amber-700/40 bg-amber-50 text-[#92400E]',
      };
    case 'PENDING_REVIEW':
      return {
        label: 'Pending review',
        icon: '◷',
        badgeClass: 'border-amber-700/40 bg-amber-50 text-[#92400E]',
      };
    case 'NOT_CONFIGURED':
      return {
        label: 'Not configured',
        icon: '○',
        badgeClass: 'border-border bg-background text-muted-foreground',
      };
    case 'RETIRED':
      return {
        label: 'Retired',
        icon: '–',
        badgeClass: 'border-border bg-background text-muted-foreground',
      };
    case 'RESTRICTED':
      return {
        label: 'Restricted',
        icon: '✕',
        badgeClass: 'border-destructive/40 bg-red-50 text-destructive',
      };
    case 'UNAVAILABLE':
      return {
        label: 'Unavailable',
        icon: '?',
        badgeClass: 'border-border bg-background text-muted-foreground',
      };
  }
}

export function describeAction(action: MasterActionKind): string {
  switch (action) {
    case 'READ':
      return 'Read';
    case 'EDIT':
      return 'Edit / Draft';
    case 'REVIEW':
      return 'Review';
    case 'PUBLISH':
      return 'Publish';
    case 'ACTIVATE':
      return 'Activate';
    case 'RETIRE':
      return 'Retire';
  }
}

const BLOCKED_REASON_LABELS: Record<string, string> = {
  MISSING_PERMISSION: 'Required permission is not assigned in this scope.',
  MISSING_CUSTOMER_VALUE: 'Authorized laboratory staff have not yet supplied this configuration value.',
  UNSUPPORTED_OPTION: 'This option is not supported by the current software release.',
  ENGINE_UNVALIDATED: 'Underlying engine semantics require qualified validation before use.',
  PENDING_APPROVAL: 'Pending independent approval; cannot take effect yet.',
  POLICY_UNAVAILABLE: 'Required policy revision is missing, expired, or unavailable.',
  SCOPE_MISMATCH: 'Selected context scope does not match the required scope for this action.',
  CONTEXT_STALE: 'Context, authority version, or policy revision changed. Refresh to continue.',
  DISABLED_BY_GATE: 'Disabled by an active Phase 5 release gate.',
};

export function describeBlockedReason(code: string | null | undefined): string {
  if (!code) return 'Blocked by server policy or release gate.';
  return BLOCKED_REASON_LABELS[code] ?? 'Blocked by server policy or release gate.';
}

export function describeOverrideStatus(status: MasterOverrideStatus | null | undefined): string {
  switch (status) {
    case 'LOCKED':
      return 'Locked — override not permitted';
    case 'PERMITTED':
      return 'Branch override permitted within policy';
    case 'NONE':
      return 'Organization default only';
    default:
      return 'Unavailable';
  }
}

const SAFE_ERROR_CODES: Record<string, string> = {
  STALE: 'Context, authority version, or policy revision changed. Refresh to reload Masters.',
  CONFLICT: 'Context or configuration revision changed. Refresh to reload Masters.',
  ACCESS_DENIED: 'Access denied. You do not have permission to view this Masters context.',
  POLICY_UNAVAILABLE: 'Required policy metadata is unavailable; Masters workspace cannot be rendered.',
};

/**
 * Returns predefined safe user-facing messages only.
 * Never displays arbitrary backend `error.message` strings.
 */
export function formatMastersError(error: MastersErrorInfo | null | undefined): string {
  if (!error) return 'Masters workspace information is unavailable. Try again.';
  if (error.code && error.code in SAFE_ERROR_CODES) {
    return SAFE_ERROR_CODES[error.code];
  }
  switch (error.status) {
    case 401:
      return 'Session expired or invalid. Sign in again to access Masters.';
    case 403:
      return 'Access denied. You do not have permission to view this Masters context.';
    case 409:
      return 'Context or authority version changed. Refresh to reload Masters.';
    case 423:
      return 'Workstation is locked. Unlock your session to continue.';
    case 503:
      return 'Masters service is temporarily unavailable. Try again shortly.';
    default:
      return 'Unable to load Masters workspace metadata. Try again.';
  }
}

export function resolveMastersViewState({
  status,
  context,
  expectedContextRevision,
  expectedAuthorityVersion,
  expectedPolicyRevision,
}: {
  status?: MastersStatus;
  context?: MastersContextSummary | null;
  expectedContextRevision?: string | null;
  expectedAuthorityVersion?: number | null;
  expectedPolicyRevision?: string | number | null;
}): MastersViewState {
  if (status === 'loading') return 'loading';
  if (status === 'denied') return 'denied';
  if (status === 'error') return 'error';
  if (status === 'stale') return 'stale';
  if (status === 'idle' || (!status && !context)) return 'idle';
  if (status !== 'ready') return 'unavailable';
  if (!context || !context.organizationId?.trim() || !context.contextRevision?.trim()) {
    return 'unavailable';
  }
  if (
    expectedContextRevision != null &&
    context.contextRevision !== expectedContextRevision
  ) {
    return 'stale';
  }
  if (
    expectedAuthorityVersion != null &&
    context.authorityVersion !== expectedAuthorityVersion
  ) {
    return 'stale';
  }
  if (
    expectedPolicyRevision != null &&
    String(context.policyRevision ?? '') !== String(expectedPolicyRevision)
  ) {
    return 'stale';
  }
  return 'ready';
}

/**
 * Filters exclusively by the parent-supplied explicit allowlist of known ADR-33 area IDs.
 * Unknown, duplicate, omitted, or unauthorized IDs are dropped completely so zero names,
 * counts, or details can leak.
 */
export function resolveAllowedAreas(
  allowedAreaIds: ReadonlyArray<string> | undefined,
  suppliedAreas: ReadonlyArray<MasterAreaSummary> | undefined,
): ResolvedMasterArea[] {
  if (!allowedAreaIds || allowedAreaIds.length === 0) return [];

  const allowSet = new Set<MasterAreaId>();
  for (const rawId of allowedAreaIds) {
    if (MASTER_AREA_BY_ID.has(rawId as MasterAreaId)) {
      allowSet.add(rawId as MasterAreaId);
    }
  }
  if (allowSet.size === 0) return [];

  const summaryMap = new Map<MasterAreaId, MasterAreaSummary>();
  if (suppliedAreas) {
    for (const summary of suppliedAreas) {
      if (allowSet.has(summary.areaId) && !summaryMap.has(summary.areaId)) {
        summaryMap.set(summary.areaId, summary);
      }
    }
  }

  const resolved: ResolvedMasterArea[] = [];
  for (const group of MASTER_GROUPS) {
    for (const [areaId, def] of MASTER_AREA_BY_ID.entries()) {
      if (def.group !== group.id || !allowSet.has(areaId)) continue;
      const summary = summaryMap.get(areaId);
      if (!summary) {
        resolved.push({
          definition: def,
          scope: def.defaultScope,
          lifecycle: 'UNAVAILABLE',
          recordCount: null,
          metadata: null,
          actions: [],
          blockedReason: null,
          isDraftOnly: false,
          hasSummaryData: false,
        });
      } else {
        resolved.push({
          definition: def,
          scope: summary.scope,
          lifecycle: summary.lifecycle,
          recordCount: summary.recordCount ?? null,
          metadata: summary.metadata ?? null,
          actions: summary.actions ? [...summary.actions] : [],
          blockedReason: summary.blockedReason ?? null,
          isDraftOnly: Boolean(summary.isDraftOnly),
          hasSummaryData: true,
        });
      }
    }
  }
  return resolved;
}

/**
 * Searches strictly within already-allowlisted areas. Never inspects omitted areas.
 */
export function searchAllowedAreas(
  areas: ReadonlyArray<ResolvedMasterArea>,
  query: string,
): ResolvedMasterArea[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...areas];
  return areas.filter(item => {
    const groupLabel = MASTER_GROUP_BY_ID.get(item.definition.group)?.label ?? '';
    return (
      item.definition.title.toLowerCase().includes(needle) ||
      item.definition.summary.toLowerCase().includes(needle) ||
      groupLabel.toLowerCase().includes(needle) ||
      item.definition.searchTerms.some(term => term.toLowerCase().includes(needle))
    );
  });
}

export function groupAllowedAreas(
  areas: ReadonlyArray<ResolvedMasterArea>,
): Array<{ group: MasterGroupDefinition; items: ResolvedMasterArea[] }> {
  const byGroup = new Map<string, ResolvedMasterArea[]>();
  for (const item of areas) {
    const list = byGroup.get(item.definition.group) ?? [];
    list.push(item);
    byGroup.set(item.definition.group, list);
  }
  return MASTER_GROUPS.map(group => ({
    group,
    items: byGroup.get(group.id) ?? [],
  })).filter(entry => entry.items.length > 0);
}

/**
 * Collision-free deterministic key representing tenant, branch, context revision,
 * authority version, policy revision, and deduplicated sorted allowlist.
 * Changes clear selection and hide stale data synchronously.
 */
export function computeScopeKey(
  context: MastersContextSummary | null | undefined,
  allowedAreaIds: ReadonlyArray<string> | undefined,
): string {
  const validIds = Array.from(
    new Set(
      (allowedAreaIds ?? []).filter(id => MASTER_AREA_BY_ID.has(id as MasterAreaId)),
    ),
  ).sort();
  if (!context) {
    return JSON.stringify(['none', '', '', '', '', '', validIds]);
  }
  return JSON.stringify([
    'ready',
    context.organizationId,
    context.branchId ?? '',
    context.contextRevision,
    context.authorityVersion == null ? '' : String(context.authorityVersion),
    context.policyRevision == null ? '' : String(context.policyRevision),
    validIds,
  ]);
}

export function createControlledSelectionState({
  scopeKey,
  selectedAreaId,
  selectedAreaScopeKey,
  viewState,
  isAreaAllowlisted,
}: {
  scopeKey: string;
  selectedAreaId: MasterAreaId | null | undefined;
  selectedAreaScopeKey?: string | null;
  viewState: MastersViewState;
  isAreaAllowlisted: boolean;
}): ControlledSelectionState {
  const scopeBindingValid =
    selectedAreaScopeKey === undefined || selectedAreaScopeKey === scopeKey;
  const validNow =
    viewState === 'ready' &&
    selectedAreaId != null &&
    isAreaAllowlisted &&
    scopeBindingValid;
  return {
    scopeKey,
    propAreaId: selectedAreaId,
    stale: selectedAreaId != null && !validNow,
  };
}

/**
 * Reconciles controlled selection state synchronously during render so stale
 * prior selections are hidden immediately on organization, branch, context,
 * authority, policy, allowlist, or status changes — even when the same area ID
 * remains allowlisted and the parent delays clearing it.
 */
export function reconcileControlledSelection({
  previous,
  scopeKey,
  selectedAreaId,
  selectedAreaScopeKey,
  viewState,
  isAreaAllowlisted,
}: {
  previous: ControlledSelectionState;
  scopeKey: string;
  selectedAreaId: MasterAreaId | null | undefined;
  selectedAreaScopeKey?: string | null;
  viewState: MastersViewState;
  isAreaAllowlisted: boolean;
}): ControlledSelectionState {
  // Explicit scope-key binding is authoritative on every render (including SSR and first mount).
  // Also preserve the stale marker so dropping selectedAreaScopeKey later cannot un-stale a mismatch.
  if (selectedAreaScopeKey !== undefined) {
    const validNow =
      viewState === 'ready' &&
      selectedAreaId != null &&
      isAreaAllowlisted &&
      selectedAreaScopeKey === scopeKey;
    return {
      scopeKey,
      propAreaId: selectedAreaId,
      stale: selectedAreaId != null && !validNow,
    };
  }

  // Cleared or uncontrolled: nothing stale carried over.
  if (selectedAreaId == null) {
    return { scopeKey, propAreaId: selectedAreaId, stale: false };
  }

  // Non-ready or non-allowlisted selection is never valid and stays stale if retained later.
  if (viewState !== 'ready' || !isAreaAllowlisted) {
    return { scopeKey, propAreaId: selectedAreaId, stale: true };
  }

  // A different non-null ID supplied by the parent is a new selection (valid because ready & allowlisted).
  if (selectedAreaId !== previous.propAreaId) {
    return { scopeKey, propAreaId: selectedAreaId, stale: false };
  }

  // Same ID carried over: keep hidden if scope/authority/allowlist/viewState changed or it was already stale.
  if (previous.scopeKey !== scopeKey || previous.stale) {
    return { scopeKey, propAreaId: selectedAreaId, stale: true };
  }

  // Unchanged scope and previously valid selection -> preserve.
  return { scopeKey, propAreaId: selectedAreaId, stale: false };
}

export function resolveEffectiveSelectionId({
  viewState,
  scopeKey,
  selectedAreaId,
  selectedAreaScopeKey,
  controlledState,
  localSelection,
  allowlistedIds,
}: {
  viewState: MastersViewState;
  scopeKey: string;
  selectedAreaId: MasterAreaId | null | undefined;
  selectedAreaScopeKey?: string | null;
  controlledState: ControlledSelectionState;
  localSelection: { scopeKey: string; areaId: MasterAreaId | null };
  allowlistedIds: ReadonlySet<MasterAreaId>;
}): MasterAreaId | null {
  if (viewState !== 'ready') return null;

  if (selectedAreaId !== undefined) {
    if (selectedAreaId === null || !allowlistedIds.has(selectedAreaId)) {
      return null;
    }
    if (selectedAreaScopeKey !== undefined) {
      return selectedAreaScopeKey === scopeKey ? selectedAreaId : null;
    }
    return !controlledState.stale && controlledState.scopeKey === scopeKey
      ? selectedAreaId
      : null;
  }

  if (
    localSelection.scopeKey === scopeKey &&
    localSelection.areaId !== null &&
    allowlistedIds.has(localSelection.areaId)
  ) {
    return localSelection.areaId;
  }
  return null;
}

/**
 * Keyboard navigation index helper for ArrowUp, ArrowDown, Home, and End across visible items.
 */
export function nextKeyboardIndex(
  currentIndex: number,
  key: string,
  total: number,
): number | null {
  if (total <= 0) return null;
  switch (key) {
    case 'ArrowDown':
      return currentIndex < 0 ? 0 : (currentIndex + 1) % total;
    case 'ArrowUp':
      return currentIndex < 0 ? total - 1 : (currentIndex - 1 + total) % total;
    case 'Home':
      return 0;
    case 'End':
      return total - 1;
    default:
      return null;
  }
}

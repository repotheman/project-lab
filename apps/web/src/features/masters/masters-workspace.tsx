'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  computeScopeKey,
  createControlledSelectionState,
  describeAction,
  describeBlockedReason,
  describeLifecycle,
  describeOverrideStatus,
  describeScope,
  formatMastersError,
  formatMastersTimestamp,
  formatRecordCount,
  groupAllowedAreas,
  nextKeyboardIndex,
  reconcileControlledSelection,
  resolveAllowedAreas,
  resolveEffectiveSelectionId,
  resolveMastersViewState,
  searchAllowedAreas,
} from './presentation';
import type {
  ControlledSelectionState,
  MasterAreaId,
  MastersContextSummary,
  MastersWorkspaceProps,
  ResolvedMasterArea,
} from './types';

const ACTION_BUTTON_CLASS =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:opacity-60';
const SECONDARY_BUTTON_CLASS =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

function WorkspaceHeader({
  heading,
  context,
  showSyntheticNotice,
}: {
  heading: string;
  context: MastersContextSummary | null;
  showSyntheticNotice: boolean;
}) {
  return (
    <header className="space-y-3 border-b border-border pb-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold text-foreground">{heading}</h2>
          <p className="text-sm text-muted-foreground">
            Read-only Masters workspace shell. Shows only areas explicitly allowlisted by the server.
          </p>
        </div>
        {context && (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2 md:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Laboratory</dt>
              <dd className="font-semibold text-foreground">
                {context.organizationName?.trim() || context.organizationId}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Selected site</dt>
              <dd className="font-semibold text-foreground">
                {context.branchName?.trim() || context.branchId || 'Organization scope'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Context revision</dt>
              <dd className="break-all font-mono font-semibold text-foreground">
                {context.contextRevision}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Authority / policy</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {context.authorityVersion != null ? `v${context.authorityVersion}` : 'Unavailable'}
                {' · '}
                {context.policyRevision != null && String(context.policyRevision).trim() !== ''
                  ? String(context.policyRevision)
                  : 'No policy ref'}
              </dd>
            </div>
          </dl>
        )}
      </div>

      {showSyntheticNotice && (
        <p
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Synthetic fixture data — non-production preview only. No live clinical, commercial, or pricing rules apply.
        </p>
      )}
    </header>
  );
}

function LoadingSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-4">
      <p className="text-sm font-semibold text-foreground">Loading permitted Masters workspace…</p>
      <div className="grid gap-5 lg:grid-cols-[290px_1fr]" aria-hidden="true">
        <div className="h-64 rounded-md border border-border bg-background" />
        <div className="h-64 rounded-md border border-border bg-background" />
      </div>
    </div>
  );
}

function AreaDetailPanel({
  area,
  context,
  onClearSelection,
}: {
  area: ResolvedMasterArea;
  context: MastersContextSummary;
  onClearSelection: () => void;
}) {
  const lifecycle = describeLifecycle(area.lifecycle);
  const scope = describeScope(area.scope);
  const meta = area.metadata;
  const headingId = useId();

  return (
    <article
      aria-labelledby={headingId}
      className="space-y-5 rounded-md border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={headingId} className="text-xl font-semibold text-foreground">
              {area.definition.title}
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold ${lifecycle.badgeClass}`}
            >
              <span aria-hidden="true">{lifecycle.icon}</span>
              <span>{lifecycle.label}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-xs font-semibold text-foreground">
              <span aria-hidden="true">{scope.icon}</span>
              <span>{scope.label}</span>
            </span>
          </div>
          <p className="text-sm text-muted-foreground">{area.definition.summary}</p>
        </div>
        <button
          type="button"
          className={SECONDARY_BUTTON_CLASS}
          onClick={onClearSelection}
        >
          Clear selection
        </button>
      </div>

      {area.isDraftOnly && (
        <p
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-sm font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Draft — unavailable for operational or clinical use.
        </p>
      )}

      {meta?.isSyntheticFixture && (
        <p
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Synthetic fixture metadata — not a live customer configuration.
        </p>
      )}

      {area.blockedReason && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-red-50 px-3 py-2 text-sm text-destructive"
        >
          <span aria-hidden="true">✕ </span>
          <strong>Area constrained: </strong>
          {describeBlockedReason(area.blockedReason)}
        </p>
      )}

      {!area.hasSummaryData && (
        <p
          role="status"
          className="rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground"
        >
          Metadata summary was not supplied for this allowlisted area. Missing data is shown as unavailable, never as zero or approved.
        </p>
      )}

      <dl className="grid gap-3 rounded-md border border-border bg-background p-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Laboratory</dt>
          <dd className="font-semibold text-foreground">
            {context.organizationName?.trim() || context.organizationId}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Record count</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {formatRecordCount(area.recordCount)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Revision</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {meta?.revisionLabel?.trim() || 'Unavailable'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Effective from</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {meta?.effectiveFrom != null
              ? formatMastersTimestamp(meta.effectiveFrom)
              : 'Unavailable'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Effective until</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {meta?.effectiveUntil != null
              ? formatMastersTimestamp(meta.effectiveUntil)
              : meta?.effectiveFrom != null
                ? 'Open-ended'
                : 'Unavailable'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Inheritance / override</dt>
          <dd className="font-semibold text-foreground">
            {meta?.overrideStatus ? describeOverrideStatus(meta.overrideStatus) : 'Unavailable'}
            {meta?.inheritedFrom?.trim() ? ` · from ${meta.inheritedFrom.trim()}` : ''}
          </dd>
        </div>
        {meta?.overrideStatus === 'LOCKED' && (
          <div className="sm:col-span-2 xl:col-span-3">
            <dt className="text-xs text-muted-foreground">Lock explanation</dt>
            <dd className="text-sm text-foreground">
              {describeBlockedReason(meta.lockedReason)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted-foreground">Policy revision</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {meta?.policyRevision != null && String(meta.policyRevision).trim() !== ''
              ? String(meta.policyRevision)
              : 'Unavailable'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Authority version</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {meta?.authorityVersion != null ? `v${meta.authorityVersion}` : 'Unavailable'}
          </dd>
        </div>
      </dl>

      <section aria-label="Action availability" className="space-y-2">
        <h4 className="text-base font-semibold text-foreground">Action availability</h4>
        <p className="text-xs text-muted-foreground">
          Read-only status supplied by the server. Distinct actions are never inferred from one another, titles, or catalog grants.
        </p>
        {area.actions.length === 0 ? (
          <p className="rounded-md border border-border bg-background p-3 text-sm text-muted-foreground">
            No action availability reported by server.
          </p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={`Action availability table for ${area.definition.title}`}
            className="overflow-x-auto rounded-md border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-background">
                  <th scope="col" className="px-3 py-2 font-semibold text-foreground">
                    Action
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold text-foreground">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold text-foreground">
                    Explanation
                  </th>
                </tr>
              </thead>
              <tbody>
                {area.actions.map((item, idx) => (
                  <tr key={`${item.action}-${idx}`} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-semibold text-foreground">
                      {describeAction(item.action)}
                    </td>
                    <td className="px-3 py-2">
                      {item.available ? (
                        <span className="inline-flex items-center gap-1 rounded border border-success/40 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-success">
                          <span aria-hidden="true">✓</span>
                          <span>Available</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-red-50 px-2 py-0.5 text-xs font-semibold text-destructive">
                          <span aria-hidden="true">✕</span>
                          <span>Blocked</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {item.available
                        ? 'Permitted by supplied server availability; not executable from this shell.'
                        : describeBlockedReason(item.blockedReason)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </article>
  );
}

/**
 * Isolated desktop-first, keyboard-accessible presentation component for the ADR-33
 * centralized Masters workspace. Disconnected from live navigation, APIs, pricing
 * preview, and clinical/review/publishing editors.
 */
export function MastersWorkspace({
  status,
  context,
  expectedContextRevision,
  expectedAuthorityVersion,
  expectedPolicyRevision,
  allowedAreaIds,
  areas,
  selectedAreaId,
  selectedAreaScopeKey,
  onSelectArea,
  onRefresh,
  error,
  heading = 'Masters workspace',
  showSyntheticNotice = false,
}: MastersWorkspaceProps) {
  const searchInputId = useId();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Map<MasterAreaId, HTMLButtonElement>>(new Map());

  const viewState = resolveMastersViewState({
    status,
    context,
    expectedContextRevision,
    expectedAuthorityVersion,
    expectedPolicyRevision,
  });

  const activeContext = viewState === 'ready' && context ? context : null;
  const scopeKey = useMemo(
    () => computeScopeKey(activeContext, allowedAreaIds),
    [activeContext, allowedAreaIds],
  );

  const allowlistedAreas = useMemo(
    () => (viewState === 'ready' ? resolveAllowedAreas(allowedAreaIds, areas) : []),
    [viewState, allowedAreaIds, areas],
  );
  const allowlistedIdSet = useMemo(
    () => new Set(allowlistedAreas.map(item => item.definition.id)),
    [allowlistedAreas],
  );

  const isSelectedAreaAllowlisted =
    selectedAreaId != null && allowlistedIdSet.has(selectedAreaId);

  const [searchState, setSearchState] = useState<{ scopeKey: string; query: string }>({
    scopeKey,
    query: '',
  });
  const [localSelection, setLocalSelection] = useState<{
    scopeKey: string;
    areaId: MasterAreaId | null;
  }>({
    scopeKey,
    areaId: null,
  });
  const [trackedControlledSelection, setTrackedControlledSelection] =
    useState<ControlledSelectionState>(() =>
      createControlledSelectionState({
        scopeKey,
        selectedAreaId,
        selectedAreaScopeKey,
        viewState,
        isAreaAllowlisted: isSelectedAreaAllowlisted,
      }),
    );

  // Synchronously reconcile controlled selection against the current scope key during render
  // so stale prior selections are hidden immediately on first render after any context change.
  const currentControlledSelection = reconcileControlledSelection({
    previous: trackedControlledSelection,
    scopeKey,
    selectedAreaId,
    selectedAreaScopeKey,
    viewState,
    isAreaAllowlisted: isSelectedAreaAllowlisted,
  });
  if (
    currentControlledSelection.scopeKey !== trackedControlledSelection.scopeKey ||
    currentControlledSelection.propAreaId !== trackedControlledSelection.propAreaId ||
    currentControlledSelection.stale !== trackedControlledSelection.stale
  ) {
    setTrackedControlledSelection(currentControlledSelection);
  }

  // Synchronously hide any stale query or selection from a previous scope/authority state.
  const searchQuery = searchState.scopeKey === scopeKey ? searchState.query : '';

  const effectiveSelectedId = resolveEffectiveSelectionId({
    viewState,
    scopeKey,
    selectedAreaId,
    selectedAreaScopeKey,
    controlledState: currentControlledSelection,
    localSelection,
    allowlistedIds: allowlistedIdSet,
  });

  const selectedArea = effectiveSelectedId
    ? allowlistedAreas.find(item => item.definition.id === effectiveSelectedId) ?? null
    : null;

  const filteredAreas = useMemo(
    () => searchAllowedAreas(allowlistedAreas, searchQuery),
    [allowlistedAreas, searchQuery],
  );
  const groupedAreas = useMemo(
    () => groupAllowedAreas(filteredAreas),
    [filteredAreas],
  );
  const flatVisibleIds = useMemo(
    () => groupedAreas.flatMap(g => g.items.map(item => item.definition.id)),
    [groupedAreas],
  );

  // Sync local reset and notify parent once whenever a controlled or local selection is invalidated.
  const prevScopeKeyRef = useRef(scopeKey);
  const lastClearedTokenRef = useRef<string | null>(null);
  useEffect(() => {
    const scopeChanged = prevScopeKeyRef.current !== scopeKey;
    prevScopeKeyRef.current = scopeKey;

    if (scopeChanged) {
      setSearchState({ scopeKey, query: '' });
      if (localSelection.scopeKey !== scopeKey) {
        const hadPriorLocal = localSelection.areaId !== null;
        setLocalSelection({ scopeKey, areaId: null });
        if (selectedAreaId === undefined && hadPriorLocal) {
          onSelectArea?.(null, scopeKey);
        }
      }
    }

    if (selectedAreaId !== undefined) {
      if (selectedAreaId !== null && effectiveSelectedId === null) {
        const clearToken = JSON.stringify([scopeKey, selectedAreaScopeKey ?? null, selectedAreaId]);
        if (lastClearedTokenRef.current !== clearToken) {
          lastClearedTokenRef.current = clearToken;
          onSelectArea?.(null, scopeKey);
        }
      } else {
        lastClearedTokenRef.current = null;
      }
    } else if (
      localSelection.scopeKey === scopeKey &&
      localSelection.areaId !== null &&
      effectiveSelectedId === null
    ) {
      setLocalSelection({ scopeKey, areaId: null });
      onSelectArea?.(null, scopeKey);
    }
  }, [
    scopeKey,
    selectedAreaId,
    selectedAreaScopeKey,
    effectiveSelectedId,
    localSelection,
    onSelectArea,
  ]);

  // Global "/" shortcut focuses permitted Masters search outside form inputs (UI_UX_GUIDELINES).
  useEffect(() => {
    if (viewState !== 'ready' || allowlistedAreas.length === 0) return;
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [viewState, allowlistedAreas.length]);

  const selectArea = (areaId: MasterAreaId | null) => {
    if (selectedAreaId === undefined) {
      setLocalSelection({ scopeKey, areaId });
    } else if (
      selectedAreaScopeKey === undefined &&
      areaId !== null &&
      areaId === selectedAreaId &&
      viewState === 'ready' &&
      allowlistedIdSet.has(areaId)
    ) {
      // Explicit user re-selection of the same ID within the current ready scope.
      setTrackedControlledSelection({ scopeKey, propAreaId: areaId, stale: false });
      lastClearedTokenRef.current = null;
    }
    onSelectArea?.(areaId, scopeKey);
  };

  const handleNavKeyDown = (event: KeyboardEvent<HTMLElement>, areaId: MasterAreaId) => {
    const idx = flatVisibleIds.indexOf(areaId);
    const nextIdx = nextKeyboardIndex(idx, event.key, flatVisibleIds.length);
    if (nextIdx !== null) {
      event.preventDefault();
      const nextId = flatVisibleIds[nextIdx];
      itemRefs.current.get(nextId)?.focus();
      return;
    }
    if (event.key === 'Escape' && effectiveSelectedId !== null) {
      event.preventDefault();
      selectArea(null);
      searchRef.current?.focus();
    }
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && flatVisibleIds.length > 0) {
      event.preventDefault();
      itemRefs.current.get(flatVisibleIds[0])?.focus();
    } else if (event.key === 'Escape' && searchQuery !== '') {
      event.preventDefault();
      setSearchState({ scopeKey, query: '' });
    }
  };

  return (
    <section
      aria-label={heading}
      className="space-y-5 rounded-md border border-border bg-card p-5 text-foreground"
    >
      <WorkspaceHeader
        heading={heading}
        context={activeContext}
        showSyntheticNotice={viewState === 'ready' && showSyntheticNotice}
      />

      {viewState === 'loading' && <LoadingSkeleton />}

      {viewState === 'idle' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border border-border bg-background p-4 text-sm text-muted-foreground"
        >
          No Masters workspace context loaded. Supply a verified organization context and explicit area allowlist to render permitted Masters.
        </div>
      )}

      {viewState === 'denied' && (
        <div
          role="alert"
          aria-live="assertive"
          className="space-y-2 rounded-md border border-destructive/40 bg-red-50 p-4"
        >
          <p className="text-sm font-semibold text-destructive">
            <span aria-hidden="true">✕ </span>
            Access denied — you are not permitted to view this Masters workspace.
          </p>
          <p className="text-xs text-foreground">
            No unauthorized area names, counts, or details are displayed.
          </p>
        </div>
      )}

      {viewState === 'error' && (
        <div
          role="alert"
          aria-live="assertive"
          className="space-y-3 rounded-md border border-destructive/40 bg-red-50 p-4"
        >
          <p className="text-sm font-semibold text-destructive">
            <span aria-hidden="true">✕ </span>
            {formatMastersError(error)}
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Retry Masters load
            </button>
          )}
        </div>
      )}

      {viewState === 'stale' && (
        <div
          role="alert"
          aria-live="assertive"
          className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-4"
        >
          <p className="text-sm font-semibold text-[#92400E]">
            <span aria-hidden="true">! </span>
            Unavailable — context, authority version, or policy revision changed.
          </p>
          <p className="text-sm text-foreground">
            Previous Masters navigation, counts, and selections are hidden until refreshed.
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Refresh Masters
            </button>
          )}
        </div>
      )}

      {viewState === 'unavailable' && (
        <div
          role="alert"
          aria-live="assertive"
          className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-4"
        >
          <p className="text-sm font-semibold text-[#92400E]">
            <span aria-hidden="true">! </span>
            Unavailable — required Masters context metadata is incomplete or invalid.
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Refresh Masters
            </button>
          )}
        </div>
      )}

      {viewState === 'ready' && activeContext && allowlistedAreas.length === 0 && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border border-border bg-background p-4 text-sm text-muted-foreground"
        >
          No Master areas are assigned to this context.
        </div>
      )}

      {viewState === 'ready' && activeContext && allowlistedAreas.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <aside className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={searchInputId} className="block text-sm font-semibold text-foreground">
                Search permitted Masters
              </label>
              <div className="flex gap-2">
                <input
                  ref={searchRef}
                  id={searchInputId}
                  type="search"
                  role="searchbox"
                  aria-keyshortcuts="/"
                  className="w-full rounded border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  placeholder="Filter areas… (press /)"
                  value={searchQuery}
                  onChange={e => setSearchState({ scopeKey, query: e.target.value })}
                  onKeyDown={handleSearchKeyDown}
                />
                {searchQuery !== '' && (
                  <button
                    type="button"
                    className={SECONDARY_BUTTON_CLASS}
                    onClick={() => {
                      setSearchState({ scopeKey, query: '' });
                      searchRef.current?.focus();
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                Showing {filteredAreas.length} of {allowlistedAreas.length} permitted area(s)
              </p>
            </div>

            <nav aria-label="Masters areas" className="space-y-4">
              {groupedAreas.length === 0 ? (
                <p
                  role="status"
                  className="rounded-md border border-border bg-background p-3 text-sm text-muted-foreground"
                >
                  No permitted Master areas match your search.
                </p>
              ) : (
                groupedAreas.map(({ group, items }) => (
                  <div key={group.id} className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {group.label}
                    </h3>
                    <ul className="space-y-1">
                      {items.map(item => {
                        const isSelected = effectiveSelectedId === item.definition.id;
                        const lifecycle = describeLifecycle(item.lifecycle);
                        const scope = describeScope(item.scope);
                        return (
                          <li key={item.definition.id}>
                            <button
                              ref={el => {
                                if (el) itemRefs.current.set(item.definition.id, el);
                                else itemRefs.current.delete(item.definition.id);
                              }}
                              type="button"
                              aria-current={isSelected ? 'page' : undefined}
                              onClick={() => selectArea(item.definition.id)}
                              onKeyDown={e => handleNavKeyDown(e, item.definition.id)}
                              className={`w-full cursor-pointer rounded-md border px-3 py-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                                isSelected
                                  ? 'border-primary/60 bg-sky-50 text-foreground'
                                  : 'border-border bg-card text-foreground hover:bg-background'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold">{item.definition.title}</span>
                                <span className="text-xs tabular-nums text-muted-foreground">
                                  {formatRecordCount(item.recordCount)}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${lifecycle.badgeClass}`}
                                >
                                  <span aria-hidden="true">{lifecycle.icon}</span>
                                  <span>{lifecycle.label}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                  <span aria-hidden="true">{scope.icon}</span>
                                  <span>{scope.label}</span>
                                </span>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              )}
            </nav>
          </aside>

          <div
            className="min-w-0"
            onKeyDown={event => {
              if (event.key === 'Escape' && effectiveSelectedId !== null) {
                event.preventDefault();
                selectArea(null);
                searchRef.current?.focus();
              }
            }}
          >
            {selectedArea ? (
              <AreaDetailPanel
                area={selectedArea}
                context={activeContext}
                onClearSelection={() => {
                  selectArea(null);
                  searchRef.current?.focus();
                }}
              />
            ) : (
              <div
                role="status"
                aria-live="polite"
                className="rounded-md border border-border bg-background p-6 text-sm text-muted-foreground"
              >
                Select a permitted Master area from the list to inspect its scope, lifecycle state, revision metadata, and server-reported action availability.
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

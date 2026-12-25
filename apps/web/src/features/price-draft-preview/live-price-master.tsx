'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PriceMasterWorkspace } from './price-master-workspace';
import type {
  PriceCatalogEntryRow,
  PriceMasterSaveResult,
  PriceScheduleHistoryItem,
} from './price-master-logic';
import {
  CommercialApiError,
  createPriceCategory,
  createPriceSchedule,
  fetchPriceBranches,
  fetchPriceCategories,
  fetchPriceComparison,
  fetchPriceHistory,
  fetchPriceItems,
  fetchPriceSchedules,
  formatPriceError,
  savePriceBulkRevision,
} from './api';

export interface LivePriceMasterProps {
  organizationName: string;
  branchId: string;
  branchName: string;
  revision: string;
  canManageOrg: boolean;
  canManageBranch: boolean;
  canReadPackages: boolean;
  onAccessLoss?: () => void;
}

const INPUT_CLASS =
  'w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const BTN_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-60';
const BTN_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';

export function LivePriceMaster({
  organizationName,
  branchId,
  branchName,
  revision,
  canManageOrg,
  canManageBranch,
  canReadPackages,
  onAccessLoss,
}: LivePriceMasterProps) {
  const client = useQueryClient();
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);
  const [eligibleBranches, setEligibleBranches] = useState<string[]>([]);
  const [parentOverrideRevId, setParentOverrideRevId] = useState<string>('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Category creation state
  const [showNewCat, setShowNewCat] = useState(false);
  const [catKind, setCatKind] = useState<'CUSTOMER' | 'CORPORATE'>('CUSTOMER');
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catBusy, setCatBusy] = useState(false);

  // Schedule creation state
  const [showNewSched, setShowNewSched] = useState(false);
  const [schedScope, setSchedScope] = useState<'ORG' | 'BRANCH'>(canManageOrg ? 'ORG' : 'BRANCH');
  const [schedCode, setSchedCode] = useState('');
  const [schedName, setSchedName] = useState('');
  const [schedCatId, setSchedCatId] = useState('');
  const [schedCurrency, setSchedCurrency] = useState('');
  const [schedBusy, setSchedBusy] = useState(false);

  const pendingBulkKey = useRef<{ fp: string; key: string } | null>(null);

  const branchesQuery = useQuery({
    queryKey: ['price-drafts', revision, 'branches'],
    queryFn: ({ signal }) => fetchPriceBranches(revision, signal),
    gcTime: 0,
  });
  const categoriesQuery = useQuery({
    queryKey: ['price-drafts', revision, 'categories'],
    queryFn: ({ signal }) => fetchPriceCategories(revision, signal),
    gcTime: 0,
  });
  const schedulesQuery = useQuery({
    queryKey: ['price-drafts', revision, 'schedules'],
    queryFn: ({ signal }) => fetchPriceSchedules(revision, signal),
    gcTime: 0,
  });
  const itemsQuery = useQuery({
    queryKey: ['price-drafts', revision, 'items'],
    queryFn: ({ signal }) => fetchPriceItems(revision, signal),
    gcTime: 0,
  });

  const schedules = schedulesQuery.data ?? [];
  const activeSchedule = useMemo(
    () => schedules.find(s => s.listId === selectedScheduleId) ?? schedules[0] ?? null,
    [schedules, selectedScheduleId],
  );

  const historyQuery = useQuery({
    queryKey: ['price-drafts', revision, 'history', activeSchedule?.listId],
    enabled: activeSchedule != null,
    queryFn: ({ signal }) => fetchPriceHistory(revision, activeSchedule!.listId, signal),
    gcTime: 0,
  });

  const matchingOrgSchedule = useMemo(() => {
    if (!activeSchedule) return null;
    if (activeSchedule.branchId === null) return activeSchedule;
    return (
      schedules.find(
        s =>
          s.branchId === null &&
          s.categoryId === activeSchedule.categoryId &&
          s.categoryKind === activeSchedule.categoryKind &&
          s.currency === activeSchedule.currency &&
          s.latestRevisionId != null,
      ) ?? null
    );
  }, [activeSchedule, schedules]);

  const compareOrgRevId =
    activeSchedule?.branchId === null
      ? activeSchedule.latestRevisionId
      : parentOverrideRevId || matchingOrgSchedule?.latestRevisionId || null;
  const compareBranchRevId =
    activeSchedule?.branchId != null ? activeSchedule.latestRevisionId : null;

  const compareQuery = useQuery({
    queryKey: ['price-drafts', revision, 'compare', branchId, compareOrgRevId, compareBranchRevId],
    enabled: compareOrgRevId != null,
    queryFn: ({ signal }) =>
      fetchPriceComparison(
        revision,
        {
          branchId,
          orgRevisionId: compareOrgRevId!,
          branchRevisionId: compareBranchRevId,
        },
        signal,
      ),
    gcTime: 0,
  });

  const anyError =
    branchesQuery.error ??
    categoriesQuery.error ??
    schedulesQuery.error ??
    itemsQuery.error ??
    historyQuery.error ??
    compareQuery.error;
  if (anyError instanceof CommercialApiError && [401, 423].includes(anyError.status)) {
    onAccessLoss?.();
  }

  const workspaceRows = useMemo<PriceCatalogEntryRow[]>(() => {
    if (!activeSchedule) return [];
    const byRev = new Map<string, PriceCatalogEntryRow>();
    for (const c of compareQuery.data ?? []) {
      const status =
        c.inheritanceStatus === 'INHERITED' ||
        c.inheritanceStatus === 'OVERRIDDEN' ||
        c.inheritanceStatus === 'NOT_IN_PARENT' ||
        c.inheritanceStatus === 'MISSING_BASE' ||
        c.inheritanceStatus === 'INELIGIBLE_BRANCH' ||
        c.inheritanceStatus === 'OVERLAP'
          ? c.inheritanceStatus
          : 'MISSING_BASE';
      byRev.set(c.itemRevision, {
        itemKind: c.itemKind,
        itemId: c.itemId,
        itemCode: c.itemCode,
        itemName: c.itemName,
        departmentName: c.departmentName,
        itemRevision: c.itemRevision,
        currency: c.currency,
        parentRevision: c.parentRevision,
        organizationAmount: c.organizationAmount,
        branchRevision: c.branchRevision,
        branchAmount: c.branchAmount,
        orgEffectiveFrom: c.orgEffectiveFrom,
        orgEffectiveUntil: c.orgEffectiveUntil,
        branchEffectiveFrom: c.branchEffectiveFrom,
        branchEffectiveUntil: c.branchEffectiveUntil,
        inheritanceStatus: status,
      });
    }
    // Include priceable items not yet priced in the active schedule so staff can add them in Bulk Edit.
    for (const item of itemsQuery.data ?? []) {
      if (!byRev.has(item.itemRevision)) {
        byRev.set(item.itemRevision, {
          itemKind: item.itemKind,
          itemId: item.itemId,
          itemCode: item.code,
          itemName: item.name,
          departmentName: item.groupLabel,
          itemRevision: item.itemRevision,
          currency: activeSchedule.currency,
          parentRevision: null,
          organizationAmount: null,
          branchRevision: null,
          branchAmount: null,
          orgEffectiveFrom: null,
          orgEffectiveUntil: null,
          branchEffectiveFrom: null,
          branchEffectiveUntil: null,
          inheritanceStatus: 'MISSING_BASE',
        });
      }
    }
    return Array.from(byRev.values());
  }, [activeSchedule, compareQuery.data, itemsQuery.data]);

  const historyItems = useMemo<PriceScheduleHistoryItem[]>(
    () =>
      (historyQuery.data?.items ?? []).map(r => ({
        revisionId: r.id,
        listId: r.listId,
        revision: r.revision,
        currency: r.currency,
        effectiveFrom: r.effectiveFrom,
        effectiveUntil: r.effectiveUntil,
        reason: r.reason,
        entryCount: r.testEntryCount + r.packageEntryCount,
        createdAt: r.createdAt,
        entries: [],
      })),
    [historyQuery.data],
  );

  const canEditActive =
    activeSchedule != null &&
    (activeSchedule.branchId === null ? canManageOrg : canManageBranch && activeSchedule.branchId === branchId);

  const refreshAll = async () => {
    await client.invalidateQueries({ queryKey: ['price-drafts', revision] });
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catBusy) return;
    setCatBusy(true);
    setNotice(null);
    try {
      const created = await createPriceCategory(revision, crypto.randomUUID(), {
        kind: catKind,
        code: catCode.trim().toUpperCase(),
        name: catName.trim(),
      });
      setCatCode('');
      setCatName('');
      setShowNewCat(false);
      await refreshAll();
      setSchedCatId(created.id);
      setNotice({ kind: 'success', text: `Category ${created.code} created.` });
    } catch (err) {
      setNotice({ kind: 'error', text: formatPriceError(err) });
    } finally {
      setCatBusy(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (schedBusy) return;
    const category = (categoriesQuery.data ?? []).find(c => c.id === schedCatId);
    if (!category) {
      setNotice({ kind: 'error', text: 'Select a category first.' });
      return;
    }
    setSchedBusy(true);
    setNotice(null);
    try {
      const created = await createPriceSchedule(revision, crypto.randomUUID(), {
        code: schedCode.trim().toUpperCase(),
        name: schedName.trim(),
        branchId: schedScope === 'BRANCH' ? branchId : null,
        categoryKind: category.kind,
        categoryId: category.id,
        currency: schedCurrency.trim().toUpperCase(),
      });
      setSchedCode('');
      setSchedName('');
      setShowNewSched(false);
      await refreshAll();
      setSelectedScheduleId(created.listId);
      setNotice({ kind: 'success', text: `Rate schedule ${created.code} created.` });
    } catch (err) {
      setNotice({ kind: 'error', text: formatPriceError(err) });
    } finally {
      setSchedBusy(false);
    }
  };

  const handleSaveBulk = async (input: {
    listId: string;
    expectedRevision: number;
    effectiveFrom: string;
    effectiveUntil: string | null;
    reason: string;
    entries: Array<{ itemKind: 'TEST' | 'PACKAGE'; itemRevision: string; amount: string }>;
  }): Promise<PriceMasterSaveResult> => {
    const target = schedules.find(s => s.listId === input.listId);
    if (!target) return { ok: false, message: 'Schedule not found. Reload schedules.' };
    const isBranch = target.branchId != null;
    const parentRev = isBranch ? (parentOverrideRevId || matchingOrgSchedule?.latestRevisionId || null) : null;
    if (isBranch && !parentRev) {
      return { ok: false, message: 'Select an organization parent revision before saving a branch override.' };
    }
    const body = {
      expectedRevision: input.expectedRevision,
      currency: target.currency,
      effectiveFrom: input.effectiveFrom,
      effectiveUntil: input.effectiveUntil,
      reason: input.reason,
      categoryKind: target.categoryKind,
      categoryId: target.categoryId,
      parentRevision: parentRev,
      eligibleBranches: isBranch ? [] : eligibleBranches,
      testEntries: input.entries
        .filter(e => e.itemKind === 'TEST')
        .map(e => ({ definitionRevision: e.itemRevision, amount: e.amount })),
      packageEntries: input.entries
        .filter(e => e.itemKind === 'PACKAGE')
        .map(e => ({ packageRevision: e.itemRevision, amount: e.amount })),
    };
    const fp = JSON.stringify({ listId: input.listId, body });
    if (pendingBulkKey.current?.fp !== fp) {
      pendingBulkKey.current = { fp, key: crypto.randomUUID() };
    }
    setNotice(null);
    try {
      const saved = await savePriceBulkRevision(revision, pendingBulkKey.current.key, input.listId, body);
      pendingBulkKey.current = null;
      await refreshAll();
      return { ok: true, message: `Saved draft revision #${saved.revision} for ${target.code}.`, newRevision: saved.revision };
    } catch (err) {
      if (err instanceof CommercialApiError && err.status === 409) {
        pendingBulkKey.current = null;
      }
      return { ok: false, message: formatPriceError(err) };
    }
  };

  const categories = categoriesQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const orgParentCandidates = schedules.filter(
    s =>
      activeSchedule != null &&
      s.branchId === null &&
      s.categoryId === activeSchedule.categoryId &&
      s.categoryKind === activeSchedule.categoryKind &&
      s.currency === activeSchedule.currency &&
      s.latestRevisionId != null,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          {canManageOrg && (
            <button type="button" className={BTN_SECONDARY} onClick={() => setShowNewCat(v => !v)}>
              {showNewCat ? 'Close category form' : 'New category'}
            </button>
          )}
          {(canManageOrg || canManageBranch) && (
            <button type="button" className={BTN_SECONDARY} onClick={() => setShowNewSched(v => !v)}>
              {showNewSched ? 'Close schedule form' : 'New schedule'}
            </button>
          )}
          <button type="button" className={BTN_SECONDARY} onClick={() => void refreshAll()}>
            Reload prices
          </button>
        </div>
        {!canReadPackages && (
          <p className="text-xs text-muted-foreground">
            Package entries require separate <code>package.read</code> permission to show names.
          </p>
        )}
      </div>

      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-md border px-3 py-2 text-sm ${
            notice.kind === 'error'
              ? 'border-destructive/40 bg-red-50 text-destructive'
              : 'border-success/40 bg-emerald-50 text-success'
          }`}
        >
          {notice.text}
        </p>
      )}
      {anyError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-red-50 px-3 py-2 text-sm text-destructive">
          {formatPriceError(anyError)}
        </p>
      )}

      {showNewCat && canManageOrg && (
        <form onSubmit={e => void handleCreateCategory(e)} className="grid gap-3 rounded-md border border-border bg-card p-4 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold">
            Category kind
            <select className={INPUT_CLASS} value={catKind} onChange={e => setCatKind(e.target.value as 'CUSTOMER' | 'CORPORATE')}>
              <option value="CUSTOMER">CUSTOMER</option>
              <option value="CORPORATE">CORPORATE</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Category code
            <input className={INPUT_CLASS} required maxLength={24} value={catCode} onChange={e => setCatCode(e.target.value)} placeholder="WALK_IN" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Category name
            <input className={INPUT_CLASS} required maxLength={120} value={catName} onChange={e => setCatName(e.target.value)} placeholder="Walk-in customers" />
          </label>
          <div className="sm:col-span-3">
            <button type="submit" disabled={catBusy} className={BTN_PRIMARY}>
              {catBusy ? 'Saving…' : 'Create category'}
            </button>
          </div>
        </form>
      )}

      {showNewSched && (canManageOrg || canManageBranch) && (
        <form onSubmit={e => void handleCreateSchedule(e)} className="grid gap-3 rounded-md border border-border bg-card p-4 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold">
            Schedule scope
            <select className={INPUT_CLASS} value={schedScope} onChange={e => setSchedScope(e.target.value as 'ORG' | 'BRANCH')}>
              {canManageOrg && <option value="ORG">Organization default</option>}
              {canManageBranch && <option value="BRANCH">Branch override ({branchName})</option>}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Schedule code
            <input className={INPUT_CLASS} required maxLength={24} value={schedCode} onChange={e => setSchedCode(e.target.value)} placeholder="RATE_LIST" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Schedule name
            <input className={INPUT_CLASS} required maxLength={160} value={schedName} onChange={e => setSchedName(e.target.value)} placeholder="Standard draft rates" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Category
            <select className={INPUT_CLASS} required value={schedCatId} onChange={e => setSchedCatId(e.target.value)}>
              <option value="">Select category…</option>
              {categories.filter(c => c.active).map(c => (
                <option key={c.id} value={c.id}>{c.name} ({c.code} · {c.kind})</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Currency label
            <input className={INPUT_CLASS} required maxLength={16} value={schedCurrency} onChange={e => setSchedCurrency(e.target.value)} placeholder="e.g. INR" />
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={schedBusy} className={BTN_PRIMARY}>
              {schedBusy ? 'Saving…' : 'Create schedule'}
            </button>
          </div>
        </form>
      )}

      {activeSchedule && activeSchedule.branchId === null && canManageOrg && branches.length > 0 && (
        <fieldset className="rounded-md border border-border bg-card p-3">
          <legend className="px-1 text-xs font-semibold text-foreground">
            Eligible branches for next org revision override
          </legend>
          <div className="flex flex-wrap gap-3 text-xs">
            {branches.map(b => (
              <label key={b.id} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={eligibleBranches.includes(b.id)}
                  onChange={e =>
                    setEligibleBranches(prev =>
                      e.target.checked ? [...prev, b.id] : prev.filter(id => id !== b.id),
                    )
                  }
                />
                <span>{b.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {activeSchedule && activeSchedule.branchId != null && (
        <div className="rounded-md border border-border bg-card p-3 text-xs">
          <label className="flex flex-wrap items-center gap-2 font-semibold">
            <span>Parent organization revision</span>
            <select
              className="rounded border border-border bg-background px-2 py-1 text-xs"
              value={parentOverrideRevId || matchingOrgSchedule?.latestRevisionId || ''}
              onChange={e => setParentOverrideRevId(e.target.value)}
            >
              {orgParentCandidates.length === 0 && <option value="">No org baseline revision available</option>}
              {orgParentCandidates.map(s => (
                <option key={s.latestRevisionId!} value={s.latestRevisionId!}>
                  {s.name} ({s.code} · r{s.latestRevision})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {schedulesQuery.isPending || itemsQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">Loading Price Master drafts…</p>
      ) : (
        <>
          {compareOrgRevId != null && compareQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">Refreshing price comparison…</p>
          )}
          <PriceMasterWorkspace
          organizationName={organizationName}
          selectedBranchId={branchId}
          selectedBranchName={branchName}
          canEdit={canEditActive}
          categories={categories.map(c => ({ id: c.id, kind: c.kind, code: c.code, name: c.name, active: c.active }))}
          schedules={schedules.map(s => ({
            listId: s.listId,
            code: s.code,
            name: s.name,
            description: s.description,
            branchId: s.branchId,
            categoryKind: s.categoryKind,
            categoryId: s.categoryId,
            categoryCode: s.categoryCode,
            categoryName: s.categoryName,
            currency: s.currency,
            active: s.active,
            version: s.version,
            latestRevision: s.latestRevision,
            latestEffectiveFrom: s.latestEffectiveFrom,
            latestEffectiveUntil: s.latestEffectiveUntil,
          }))}
          rows={workspaceRows}
          history={historyItems}
          selectedScheduleId={activeSchedule?.listId ?? null}
          onSelectSchedule={listId => {
            setSelectedScheduleId(listId);
            setParentOverrideRevId('');
            setNotice(null);
          }}
          onSaveBulkRevision={canEditActive ? handleSaveBulk : undefined}
          heading="Rate Master (draft)"
        />
        </>
      )}
    </div>
  );
}

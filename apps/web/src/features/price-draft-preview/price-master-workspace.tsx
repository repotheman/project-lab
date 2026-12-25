'use client';

import { useId, useMemo, useState } from 'react';
import {
  bulkRevisionSchema,
  computeBulkDiffRows,
  currentUtcIso,
  describeInheritanceStatus,
  filterPriceRows,
  formatUtcTimestamp,
  priceAmountSchema,
  type BulkDiffPreviewRow,
  type PriceCatalogEntryRow,
  type PriceCategoryOption,
  type PriceInheritanceStatus,
  type PriceMasterSaveResult,
  type PriceScheduleHistoryItem,
  type PriceScheduleSummaryItem,
} from './price-master-logic';

export interface PriceMasterWorkspaceProps {
  organizationName: string;
  selectedBranchId: string | null;
  selectedBranchName: string | null;
  canEdit: boolean;
  categories: ReadonlyArray<PriceCategoryOption>;
  schedules: ReadonlyArray<PriceScheduleSummaryItem>;
  rows: ReadonlyArray<PriceCatalogEntryRow>;
  history: ReadonlyArray<PriceScheduleHistoryItem>;
  selectedScheduleId: string | null;
  onSelectSchedule?: (listId: string) => void;
  onSaveBulkRevision?: (input: {
    listId: string;
    expectedRevision: number;
    effectiveFrom: string;
    effectiveUntil: string | null;
    reason: string;
    entries: Array<{ itemKind: 'TEST' | 'PACKAGE'; itemRevision: string; amount: string }>;
  }) => Promise<PriceMasterSaveResult> | PriceMasterSaveResult;
  heading?: string;
}

const BUTTON_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60';
const BUTTON_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

/**
 * Isolated, props-only interactive Price Master draft workspace.
 * Zero direct HTTP calls, zero live billing routes, zero tax/rounding/checkout logic.
 */
export function PriceMasterWorkspace({
  organizationName,
  selectedBranchId,
  selectedBranchName,
  canEdit,
  categories,
  schedules,
  rows,
  history,
  selectedScheduleId,
  onSelectSchedule,
  onSaveBulkRevision,
  heading = 'Price Master (draft preview)',
}: PriceMasterWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('');
  const [currency, setCurrency] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PriceInheritanceStatus>('ALL');
  const [kindFilter, setKindFilter] = useState<'ALL' | 'TEST' | 'PACKAGE'>('ALL');
  const [scopeTab, setScopeTab] = useState<'entries' | 'bulk' | 'history'>('entries');

  const effectiveFromId = useId();
  const [bulkAmounts, setBulkAmounts] = useState<Record<string, string>>({});
  const [effectiveFrom, setEffectiveFrom] = useState(() => currentUtcIso());
  const [effectiveUntil, setEffectiveUntil] = useState('');
  const [reason, setReason] = useState('');
  const [previewRows, setPreviewRows] = useState<BulkDiffPreviewRow[] | null>(null);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null);

  const activeSchedule = useMemo(
    () => schedules.find(s => s.listId === selectedScheduleId) ?? schedules[0] ?? null,
    [schedules, selectedScheduleId],
  );

  const departments = useMemo(
    () => Array.from(new Set(rows.map(r => r.departmentName))).sort(),
    [rows],
  );
  const currencies = useMemo(
    () => Array.from(new Set(rows.map(r => r.currency))).sort(),
    [rows],
  );

  const filteredRows = useMemo(
    () => filterPriceRows(rows, { query, department, currency, status: statusFilter, itemKind: kindFilter }),
    [rows, query, department, currency, statusFilter, kindFilter],
  );

  const counts = useMemo(() => {
    let inherited = 0;
    let overridden = 0;
    let flagged = 0;
    for (const r of rows) {
      if (r.inheritanceStatus === 'INHERITED') inherited += 1;
      else if (r.inheritanceStatus === 'OVERRIDDEN') overridden += 1;
      else flagged += 1;
    }
    return { inherited, overridden, flagged };
  }, [rows]);

  const activeSnapshot = history.find(h => h.revisionId === selectedSnapshotId) ?? null;

  const isBranchSchedule = activeSchedule?.branchId != null;

  const startBulkFromCurrent = () => {
    const seeded: Record<string, string> = {};
    for (const r of rows) {
      const current = isBranchSchedule ? (r.branchAmount ?? '') : (r.organizationAmount ?? '');
      seeded[r.itemRevision] = current;
    }
    setBulkAmounts(seeded);
    setEffectiveFrom(activeSchedule?.latestEffectiveFrom ?? currentUtcIso());
    setEffectiveUntil(activeSchedule?.latestEffectiveUntil ?? '');
    setPreviewRows(null);
    setFormErrors([]);
    setFeedback(null);
    setScopeTab('bulk');
  };

  const buildBulkPayload = () => {
    const entries: Array<{ itemKind: 'TEST' | 'PACKAGE'; itemRevision: string; amount: string }> = [];
    const errors: string[] = [];
    for (const r of rows) {
      const raw = (bulkAmounts[r.itemRevision] ?? '').trim();
      if (raw === '') continue;
      const parsed = priceAmountSchema.safeParse(raw);
      if (!parsed.success) {
        errors.push(`${r.itemCode}: ${parsed.error.issues[0]?.message ?? 'Invalid decimal'}`);
        continue;
      }
      entries.push({ itemKind: r.itemKind, itemRevision: r.itemRevision, amount: parsed.data });
    }
    if (errors.length > 0) return { errors, payload: null };
    const validated = bulkRevisionSchema.safeParse({
      effectiveFrom,
      effectiveUntil,
      reason,
      entries,
    });
    if (!validated.success) {
      return {
        errors: validated.error.issues.map(i => i.message),
        payload: null,
      };
    }
    return { errors: [], payload: validated.data };
  };

  const handlePreviewBulk = () => {
    setFeedback(null);
    const { errors, payload } = buildBulkPayload();
    if (errors.length > 0 || !payload) {
      setFormErrors(errors);
      setPreviewRows(null);
      return;
    }
    setFormErrors([]);
    const baseline = rows.map(r => ({
      itemKind: r.itemKind,
      itemRevision: r.itemRevision,
      itemCode: r.itemCode,
      itemName: r.itemName,
      amount: isBranchSchedule ? r.branchAmount : r.organizationAmount,
    }));
    setPreviewRows(computeBulkDiffRows(baseline, bulkAmounts));
  };

  const handleSaveBulk = async () => {
    if (!canEdit || !activeSchedule || !onSaveBulkRevision || saving) return;
    setFeedback(null);
    const { errors, payload } = buildBulkPayload();
    if (errors.length > 0 || !payload) {
      setFormErrors(errors);
      return;
    }
    setFormErrors([]);
    setSaving(true);
    try {
      const result = await onSaveBulkRevision({
        listId: activeSchedule.listId,
        expectedRevision: activeSchedule.latestRevision,
        effectiveFrom: payload.effectiveFrom,
        effectiveUntil: payload.effectiveUntil || null,
        reason: payload.reason,
        entries: payload.entries,
      });
      if (result.ok) {
        setFeedback({ kind: 'success', text: result.message });
        setReason('');
        setPreviewRows(null);
      } else {
        // Preserve unsaved bulk amounts on conflict or validation failure so staff can review & retry.
        setFeedback({ kind: 'error', text: result.message });
      }
    } catch {
      setFeedback({
        kind: 'error',
        text: 'Save failed unexpectedly. Your unsaved draft entries remain intact.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label={heading}
      className="space-y-5 rounded-md border border-border bg-card p-5 text-foreground"
    >
      <header className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-foreground">{heading}</h2>
            <p className="text-sm text-muted-foreground">
              {organizationName} ·{' '}
              {selectedBranchId
                ? `Selected branch: ${selectedBranchName ?? selectedBranchId}`
                : 'Organization default scope'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs tabular-nums">
            <span className="rounded border border-border bg-background px-2.5 py-1 font-semibold">
              ○ Inherited: {counts.inherited}
            </span>
            <span className="rounded border border-primary/40 bg-sky-50 px-2.5 py-1 font-semibold text-primary">
              ◆ Overridden: {counts.overridden}
            </span>
            {counts.flagged > 0 && (
              <span className="rounded border border-destructive/40 bg-red-50 px-2.5 py-1 font-semibold text-destructive">
                ! Needs review: {counts.flagged}
              </span>
            )}
          </div>
        </div>
        <p
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Isolated draft preview — not connected to live pricing, estimates, billing, or tax rules. Amounts are stored verbatim as plain decimals with no rounding or currency conversion.
        </p>
      </header>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs font-semibold">
            <span>Schedule</span>
            <select
              className="rounded border border-border bg-background px-3 py-2 text-sm"
              value={activeSchedule?.listId ?? ''}
              onChange={e => {
                setPreviewRows(null);
                setFormErrors([]);
                setFeedback(null);
                setBulkAmounts({});
                setSelectedSnapshotId(null);
                setScopeTab('entries');
                onSelectSchedule?.(e.target.value);
              }}
            >
              {schedules.length === 0 && <option value="">No schedules configured</option>}
              {schedules.map(s => (
                <option key={s.listId} value={s.listId}>
                  {s.code} · {s.name} ({s.branchId ? 'Branch override' : 'Org default'} · {s.currency} · rev #{s.latestRevision})
                </option>
              ))}
            </select>
          </label>
          <div className="text-xs text-muted-foreground">
            Categories configured: <strong className="tabular-nums text-foreground">{categories.length}</strong>
          </div>
        </div>

        <nav aria-label="Price Master views" className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-current={scopeTab === 'entries' ? 'page' : undefined}
            className={scopeTab === 'entries' ? BUTTON_PRIMARY : BUTTON_SECONDARY}
            onClick={() => setScopeTab('entries')}
          >
            Entries &amp; inheritance
          </button>
          {canEdit && (
            <button
              type="button"
              aria-current={scopeTab === 'bulk' ? 'page' : undefined}
              className={scopeTab === 'bulk' ? BUTTON_PRIMARY : BUTTON_SECONDARY}
              onClick={startBulkFromCurrent}
            >
              Bulk edit
            </button>
          )}
          <button
            type="button"
            aria-current={scopeTab === 'history' ? 'page' : undefined}
            className={scopeTab === 'history' ? BUTTON_PRIMARY : BUTTON_SECONDARY}
            onClick={() => setScopeTab('history')}
          >
            Revision history ({history.length})
          </button>
        </nav>
      </div>

      {feedback && (
        <p
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-md border px-3 py-2 text-sm ${
            feedback.kind === 'error'
              ? 'border-destructive/40 bg-red-50 text-destructive'
              : 'border-success/40 bg-emerald-50 text-success'
          }`}
        >
          {feedback.kind === 'error' ? '✕ ' : '✓ '}
          {feedback.text}
        </p>
      )}

      {scopeTab === 'entries' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs font-semibold">
              <span>Search items</span>
              <input
                type="search"
                className="rounded border border-border bg-background px-3 py-2 text-sm"
                placeholder="Code, name, or department"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Department</span>
              <select
                className="rounded border border-border bg-background px-3 py-2 text-sm"
                value={department}
                onChange={e => setDepartment(e.target.value)}
              >
                <option value="">All departments</option>
                {departments.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Currency</span>
              <select
                className="rounded border border-border bg-background px-3 py-2 text-sm"
                value={currency}
                onChange={e => setCurrency(e.target.value)}
              >
                <option value="">All currencies</option>
                {currencies.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Item kind</span>
              <select
                className="rounded border border-border bg-background px-3 py-2 text-sm"
                value={kindFilter}
                onChange={e => setKindFilter(e.target.value as 'ALL' | 'TEST' | 'PACKAGE')}
              >
                <option value="ALL">Tests &amp; packages</option>
                <option value="TEST">Tests only</option>
                <option value="PACKAGE">Packages only</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Status</span>
              <select
                className="rounded border border-border bg-background px-3 py-2 text-sm"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as 'ALL' | PriceInheritanceStatus)}
              >
                <option value="ALL">All statuses</option>
                <option value="INHERITED">Inherited from org</option>
                <option value="OVERRIDDEN">Branch override</option>
                <option value="MISSING_BASE">Missing org default</option>
                <option value="NOT_IN_PARENT">Not in org parent</option>
                <option value="INELIGIBLE_BRANCH">Branch not eligible</option>
                <option value="OVERLAP">Window overlap</option>
              </select>
            </label>
          </div>

          {filteredRows.length === 0 ? (
            <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
              No draft price entries match your filters.
            </p>
          ) : (
            <div tabIndex={0} role="region" aria-label="Price entries table" className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-background">
                    <th scope="col" className="px-3 py-2 font-semibold">Code</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Item</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Kind</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Department</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Org default</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Branch override</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Effective window (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map(row => {
                    const badge = describeInheritanceStatus(row.inheritanceStatus);
                    const winFrom = row.branchEffectiveFrom ?? row.orgEffectiveFrom;
                    const winUntil = row.branchEffectiveFrom ? row.branchEffectiveUntil : row.orgEffectiveUntil;
                    return (
                      <tr key={`${row.itemKind}:${row.itemRevision}`} className="border-b border-border last:border-b-0">
                        <td className="px-3 py-2 font-mono font-semibold">{row.itemCode}</td>
                        <td className="px-3 py-2">{row.itemName}</td>
                        <td className="px-3 py-2 text-xs">{row.itemKind}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{row.departmentName}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.organizationAmount !== null ? `${row.organizationAmount} ${row.currency}` : 'Not set'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.branchAmount !== null ? `${row.branchAmount} ${row.currency}` : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold ${badge.badgeClass}`}>
                            <span aria-hidden="true">{badge.icon}</span>
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs tabular-nums text-muted-foreground">
                          {formatUtcTimestamp(winFrom)} → {formatUtcTimestamp(winUntil)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {scopeTab === 'bulk' && canEdit && activeSchedule && (
        <div className="space-y-4 rounded border border-border bg-background p-4">
          <div>
            <h3 className="text-base font-semibold">
              Bulk revision for {activeSchedule.code} (expected revision #{activeSchedule.latestRevision})
            </h3>
            <p className="text-xs text-muted-foreground">
              Enter exact nonnegative plain decimals. Leave blank to omit an item from this revision. Zero automatic rounding or markup is applied.
            </p>
          </div>
          <fieldset disabled={saving} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="grid gap-1 text-xs font-semibold">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={effectiveFromId}>Effective from (UTC)</label>
                <button
                  type="button"
                  className="cursor-pointer font-normal text-primary underline disabled:opacity-50"
                  onClick={() => setEffectiveFrom(currentUtcIso())}
                >
                  Use now
                </button>
              </div>
              <input
                id={effectiveFromId}
                className="rounded border border-border bg-card px-3 py-2 text-sm font-mono"
                value={effectiveFrom}
                onChange={e => setEffectiveFrom(e.target.value)}
                placeholder="YYYY-MM-DDTHH:MM:SSZ"
              />
              <span className="font-normal text-muted-foreground">
                {activeSchedule.latestEffectiveFrom
                  ? 'Initialized from saved revision; edit explicitly to change.'
                  : 'Defaults to current UTC time when opened; edit explicitly if scheduling another time.'}
              </span>
            </div>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Effective until (UTC, optional)</span>
              <input
                className="rounded border border-border bg-card px-3 py-2 text-sm font-mono"
                value={effectiveUntil}
                onChange={e => setEffectiveUntil(e.target.value)}
                placeholder="Leave blank for open-ended"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Revision reason</span>
              <input
                className="rounded border border-border bg-card px-3 py-2 text-sm"
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Reason for this draft revision"
              />
            </label>
          </div>

          <div className="overflow-x-auto rounded border border-border bg-card">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-background">
                  <th scope="col" className="px-3 py-2">Code</th>
                  <th scope="col" className="px-3 py-2">Item</th>
                  <th scope="col" className="px-3 py-2 text-right">Current ({activeSchedule.currency})</th>
                  <th scope="col" className="px-3 py-2 text-right">Proposed ({activeSchedule.currency})</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.itemRevision} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-mono font-semibold">{r.itemCode}</td>
                    <td className="px-3 py-2">{r.itemName}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                      {(isBranchSchedule ? r.branchAmount : r.organizationAmount) ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        aria-label={`Proposed amount for ${r.itemCode}`}
                        inputMode="decimal"
                        className="w-40 rounded border border-border bg-background px-2 py-1 text-right font-mono text-sm tabular-nums"
                        value={bulkAmounts[r.itemRevision] ?? ''}
                        onChange={e => {
                          setBulkAmounts(prev => ({ ...prev, [r.itemRevision]: e.target.value }));
                          setPreviewRows(null);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {formErrors.length > 0 && (
            <ul role="alert" className="list-disc space-y-1 rounded border border-destructive/40 bg-red-50 px-6 py-2 text-xs text-destructive">
              {formErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-3">
            <button type="button" className={BUTTON_SECONDARY} onClick={handlePreviewBulk}>
              Preview bulk diff
            </button>
            <button
              type="button"
              className={BUTTON_PRIMARY}
              disabled={saving || !onSaveBulkRevision}
              onClick={() => void handleSaveBulk()}
            >
              {saving ? 'Saving draft revision…' : 'Save new draft revision'}
            </button>
          </div>
          </fieldset>

          {previewRows && (
            <div className="space-y-2 rounded border border-border bg-card p-3">
              <h4 className="text-sm font-semibold">Bulk diff preview (dry run)</h4>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="py-1 pr-3">Code</th>
                    <th className="py-1 pr-3 text-right">Previous</th>
                    <th className="py-1 pr-3 text-right">Proposed</th>
                    <th className="py-1">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map(p => (
                    <tr key={p.itemRevision} className="border-b border-border last:border-b-0">
                      <td className="py-1 pr-3 font-mono">{p.itemCode}</td>
                      <td className="py-1 pr-3 text-right font-mono tabular-nums">{p.previousAmount ?? '—'}</td>
                      <td className="py-1 pr-3 text-right font-mono tabular-nums">{p.proposedAmount ?? '—'}</td>
                      <td className="py-1 font-semibold">{p.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {scopeTab === 'history' && (
        <div className="space-y-4">
          {history.length === 0 ? (
            <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
              No saved revisions for this schedule yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-background">
                    <th className="px-3 py-2">Revision</th>
                    <th className="px-3 py-2">Effective window (UTC)</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2 text-right">Entries</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map(item => (
                    <tr key={item.revisionId} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2 font-mono font-semibold">#{item.revision}</td>
                      <td className="px-3 py-2 text-xs tabular-nums">
                        {formatUtcTimestamp(item.effectiveFrom)} → {formatUtcTimestamp(item.effectiveUntil)}
                      </td>
                      <td className="px-3 py-2">{item.reason}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{item.entryCount}</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          className={BUTTON_SECONDARY}
                          onClick={() => setSelectedSnapshotId(item.revisionId)}
                        >
                          View snapshot
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeSnapshot && (
            <article className="space-y-3 rounded border border-primary/40 bg-background p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold">
                  Revision #{activeSnapshot.revision} (immutable snapshot)
                </h3>
                <button
                  type="button"
                  className={BUTTON_SECONDARY}
                  onClick={() => setSelectedSnapshotId(null)}
                >
                  Close snapshot
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                {activeSnapshot.reason} · Recorded {formatUtcTimestamp(activeSnapshot.createdAt)}
              </p>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="py-1 pr-3">Code</th>
                    <th className="py-1 pr-3">Item</th>
                    <th className="py-1 text-right">Amount ({activeSnapshot.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSnapshot.entries.map(e => (
                    <tr key={e.itemRevision} className="border-b border-border last:border-b-0">
                      <td className="py-1 pr-3 font-mono">{e.itemCode}</td>
                      <td className="py-1 pr-3">{e.itemName}</td>
                      <td className="py-1 text-right font-mono tabular-nums">{e.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          )}
        </div>
      )}
    </section>
  );
}

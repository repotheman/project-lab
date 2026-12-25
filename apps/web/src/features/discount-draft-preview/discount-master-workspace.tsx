'use client';

import { useId, useMemo, useState } from 'react';
import {
  compareNonNegativeDecimals,
  createDiscountSchema,
  currentUtcIso,
  describeDiscountKind,
  describeOverrideMode,
  discountRevisionSchema,
  PLAIN_DECIMAL_REGEX,
  resolveDiscountPreview,
  utcOrderKey,
  utcTimestampSchema,
  validateBranchOverrideAgainstParent,
} from './logic';
import type {
  DiscountAuditItem,
  DiscountBranchOption,
  DiscountEmployeeOption,
  DiscountKind,
  DiscountRestrictionItem,
  DiscountRevisionItem,
  DiscountSaveResult,
  DiscountSummaryItem,
  OverrideMode,
} from './types';

export interface DiscountMasterWorkspaceProps {
  organizationName: string;
  selectedBranchId: string;
  branches: ReadonlyArray<DiscountBranchOption>;
  employees: ReadonlyArray<DiscountEmployeeOption>;
  canManage: boolean;
  canRestrict: boolean;
  definitions: ReadonlyArray<DiscountSummaryItem>;
  revisions: ReadonlyArray<DiscountRevisionItem>;
  restrictions: ReadonlyArray<DiscountRestrictionItem>;
  auditLog: ReadonlyArray<DiscountAuditItem>;
  selectedDefinitionId: string | null;
  onSelectDefinition?: (definitionId: string) => void;
  onCreateDefinition?: (input: {
    code: string;
    kind: DiscountKind;
    name: string;
    maxValue: string;
    unit: string;
    overrideMode: OverrideMode;
    requiresReason: boolean;
    requiresApprovalRef: boolean;
    allowManualEntry: boolean;
    effectiveFrom: string;
    effectiveUntil: string | null;
    reason: string;
  }) => Promise<DiscountSaveResult> | DiscountSaveResult;
  onSaveRevision?: (input: {
    definitionId: string;
    branchId: string | null;
    parentRevision: string | null;
    name: string;
    active: boolean;
    maxValue: string;
    unit: string;
    overrideMode: OverrideMode;
    requiresReason: boolean;
    requiresApprovalRef: boolean;
    allowManualEntry: boolean;
    effectiveFrom: string;
    effectiveUntil: string | null;
    eligibleBranches: string[];
    reason: string;
  }) => Promise<DiscountSaveResult> | DiscountSaveResult;
  onAddRestriction?: (input: {
    definitionId: string;
    membershipId: string;
    branchId: string | null;
    ceiling: string;
    unit: string;
    validFrom: string;
    validUntil: string | null;
    reason: string;
  }) => Promise<DiscountSaveResult> | DiscountSaveResult;
  onRevokeRestriction?: (restrictionId: string, reason: string) => Promise<DiscountSaveResult> | DiscountSaveResult;
  heading?: string;
}

const BUTTON_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60';
const BUTTON_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

/**
 * Isolated, props-only interactive Discount Master draft workspace.
 * Zero live API calls, zero discount stacking/tax/allocation math, zero checkout controls.
 */
export function DiscountMasterWorkspace({
  organizationName,
  selectedBranchId,
  branches,
  employees,
  canManage,
  canRestrict,
  definitions,
  revisions,
  restrictions,
  auditLog,
  selectedDefinitionId,
  onSelectDefinition,
  onCreateDefinition,
  onSaveRevision,
  onAddRestriction,
  onRevokeRestriction,
  heading = 'Discount Master (draft preview)',
}: DiscountMasterWorkspaceProps) {
  const newFromId = useId();
  const ovFromId = useId();
  const previewTimeId = useId();
  const resValidFromId = useId();
  const [tab, setTab] = useState<'definitions' | 'override' | 'restrictions' | 'audit'>('definitions');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'ALL' | DiscountKind>('ALL');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newKind, setNewKind] = useState<DiscountKind>('PERCENTAGE');
  const [newName, setNewName] = useState('');
  const [newMax, setNewMax] = useState('');
  const [newUnit, setNewUnit] = useState('PERCENT');
  const [newMode, setNewMode] = useState<OverrideMode>('LOCKED');
  const [newReqReason, setNewReqReason] = useState(true);
  const [newReqApproval, setNewReqApproval] = useState(false);
  const [newAllowManual, setNewAllowManual] = useState(true);
  const [newFrom, setNewFrom] = useState(() => currentUtcIso());
  const [newUntil, setNewUntil] = useState('');
  const [newReason, setNewReason] = useState('');

  // Branch override form state (seeded from saved override or parent org revision when opened)
  const [ovMax, setOvMax] = useState('');
  const [ovReqReason, setOvReqReason] = useState(true);
  const [ovReqApproval, setOvReqApproval] = useState(true);
  const [ovAllowManual, setOvAllowManual] = useState(true);
  const [ovFrom, setOvFrom] = useState('');
  const [ovUntil, setOvUntil] = useState('');
  const [ovReason, setOvReason] = useState('');

  // Employee restriction form state
  const [resEmp, setResEmp] = useState(employees[0]?.membershipId ?? '');
  const [resScope, setResScope] = useState<'BRANCH' | 'ORGANIZATION'>('BRANCH');
  const [resCeiling, setResCeiling] = useState('');
  const [resValidFrom, setResValidFrom] = useState(() => currentUtcIso());
  const [resValidUntil, setResValidUntil] = useState('');
  const [resReason, setResReason] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  // Preview time & employee
  const [previewEventTime, setPreviewEventTime] = useState(() => currentUtcIso());
  const [previewEmployeeId, setPreviewEmployeeId] = useState(employees[0]?.membershipId ?? '');

  const filteredDefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return definitions.filter(d => {
      if (kindFilter !== 'ALL' && d.kind !== kindFilter) return false;
      if (!q) return true;
      return d.code.toLowerCase().includes(q) || d.latestName.toLowerCase().includes(q);
    });
  }, [definitions, search, kindFilter]);

  const activeDef = useMemo(
    () => definitions.find(d => d.definitionId === selectedDefinitionId) ?? definitions[0] ?? null,
    [definitions, selectedDefinitionId],
  );

  const defOrgRevision = useMemo(
    () =>
      activeDef
        ? revisions
            .filter(r => r.definitionId === activeDef.definitionId && r.branchId === null)
            .sort((a, b) => b.revision - a.revision)[0] ?? null
        : null,
    [revisions, activeDef],
  );

  const defBranchOverride = useMemo(
    () =>
      activeDef
        ? revisions
            .filter(r => r.definitionId === activeDef.definitionId && r.branchId === selectedBranchId)
            .sort((a, b) => b.revision - a.revision)[0] ?? null
        : null,
    [revisions, activeDef, selectedBranchId],
  );

  const defRestrictions = useMemo(
    () => (activeDef ? restrictions.filter(r => r.definitionId === activeDef.definitionId) : []),
    [restrictions, activeDef],
  );

  const effectivePreview = useMemo(() => {
    if (!defOrgRevision) return null;
    return resolveDiscountPreview({
      orgRevision: defOrgRevision,
      branchOverride: defBranchOverride,
      branchId: selectedBranchId,
      restrictions: defRestrictions,
      membershipId: previewEmployeeId || null,
      eventTime: previewEventTime,
      evaluationTime: previewEventTime,
    });
  }, [defOrgRevision, defBranchOverride, selectedBranchId, defRestrictions, previewEmployeeId, previewEventTime]);

  const branchName = (id: string | null) =>
    id === null ? 'Organization-wide' : branches.find(b => b.id === id)?.name ?? id;

  const submitCreate = async () => {
    if (!canManage || !onCreateDefinition || busy) return;
    setFeedback(null);
    const parsed = createDiscountSchema.safeParse({
      code: newCode,
      kind: newKind,
      name: newName,
      maxValue: newMax,
      unit: newUnit,
      overrideMode: newMode,
      requiresReason: newReqReason,
      requiresApprovalRef: newReqApproval,
      allowManualEntry: newAllowManual,
      effectiveFrom: newFrom,
      effectiveUntil: newUntil,
      reason: newReason,
    });
    if (!parsed.success) {
      setFeedback({ kind: 'error', text: parsed.error.issues.map(i => i.message).join(' ') });
      return;
    }
    setBusy(true);
    try {
      const res = await onCreateDefinition({
        ...parsed.data,
        effectiveUntil: parsed.data.effectiveUntil || null,
      });
      setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        setShowCreate(false);
        setNewCode('');
        setNewName('');
        setNewMax('');
        setNewReason('');
      }
    } finally {
      setBusy(false);
    }
  };

  const submitBranchOverride = async () => {
    if (!canManage || !onSaveRevision || !defOrgRevision || busy) return;
    setFeedback(null);
    const parsed = discountRevisionSchema.safeParse({
      kind: defOrgRevision.kind,
      name: `${defOrgRevision.name} (branch override)`,
      active: true,
      maxValue: ovMax,
      unit: defOrgRevision.unit,
      overrideMode: 'LOCKED',
      requiresReason: ovReqReason,
      requiresApprovalRef: ovReqApproval,
      allowManualEntry: ovAllowManual,
      effectiveFrom: ovFrom,
      effectiveUntil: ovUntil,
      reason: ovReason,
      isBranchOverride: true,
      eligibleBranches: [],
    });
    if (!parsed.success) {
      setFeedback({ kind: 'error', text: parsed.error.issues.map(i => i.message).join(' ') });
      return;
    }
    const violation = validateBranchOverrideAgainstParent(defOrgRevision, selectedBranchId, {
      unit: parsed.data.unit,
      maxValue: parsed.data.maxValue,
      requiresReason: parsed.data.requiresReason,
      requiresApprovalRef: parsed.data.requiresApprovalRef,
      allowManualEntry: parsed.data.allowManualEntry,
      effectiveFrom: parsed.data.effectiveFrom,
      effectiveUntil: parsed.data.effectiveUntil || null,
    });
    if (violation) {
      setFeedback({ kind: 'error', text: violation });
      return;
    }
    setBusy(true);
    try {
      const res = await onSaveRevision({
        definitionId: defOrgRevision.definitionId,
        branchId: selectedBranchId,
        parentRevision: defOrgRevision.id,
        name: parsed.data.name,
        active: true,
        maxValue: parsed.data.maxValue,
        unit: parsed.data.unit,
        overrideMode: 'LOCKED',
        requiresReason: parsed.data.requiresReason,
        requiresApprovalRef: parsed.data.requiresApprovalRef,
        allowManualEntry: parsed.data.allowManualEntry,
        effectiveFrom: parsed.data.effectiveFrom,
        effectiveUntil: parsed.data.effectiveUntil || null,
        eligibleBranches: [],
        reason: parsed.data.reason,
      });
      setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) setOvReason('');
    } finally {
      setBusy(false);
    }
  };

  const submitRestriction = async () => {
    if (!canRestrict || !onAddRestriction || !defOrgRevision || busy) return;
    setFeedback(null);
    const trimmedCeiling = resCeiling.trim();
    const trimmedFrom = resValidFrom.trim();
    const trimmedUntil = resValidUntil.trim();
    if (!resEmp || !trimmedCeiling || !resReason.trim()) {
      setFeedback({ kind: 'error', text: 'Select an employee, enter a ceiling, and provide a reason.' });
      return;
    }
    if (!PLAIN_DECIMAL_REGEX.test(trimmedCeiling)) {
      setFeedback({ kind: 'error', text: 'Enter a nonnegative plain decimal ceiling without exponent notation.' });
      return;
    }
    if (defOrgRevision.kind === 'PERCENTAGE' && compareNonNegativeDecimals(trimmedCeiling, '100') > 0) {
      setFeedback({ kind: 'error', text: 'Percentage restriction ceiling cannot exceed 100.' });
      return;
    }
    const parsedFrom = utcTimestampSchema.safeParse(trimmedFrom);
    if (!parsedFrom.success) {
      setFeedback({ kind: 'error', text: parsedFrom.error.issues[0]?.message ?? 'Invalid Valid from UTC timestamp.' });
      return;
    }
    if (trimmedUntil) {
      const parsedUntil = utcTimestampSchema.safeParse(trimmedUntil);
      if (!parsedUntil.success) {
        setFeedback({ kind: 'error', text: parsedUntil.error.issues[0]?.message ?? 'Invalid Valid until UTC timestamp.' });
        return;
      }
      if (utcOrderKey(parsedUntil.data) <= utcOrderKey(parsedFrom.data)) {
        setFeedback({ kind: 'error', text: 'Valid until must be strictly after Valid from.' });
        return;
      }
    }
    setBusy(true);
    try {
      const res = await onAddRestriction({
        definitionId: defOrgRevision.definitionId,
        membershipId: resEmp,
        branchId: resScope === 'BRANCH' ? selectedBranchId : null,
        ceiling: trimmedCeiling,
        unit: defOrgRevision.unit,
        validFrom: parsedFrom.data,
        validUntil: trimmedUntil || null,
        reason: resReason.trim(),
      });
      setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        setResCeiling('');
        setResReason('');
        setResValidUntil('');
      }
    } finally {
      setBusy(false);
    }
  };

  const seedOverrideForm = () => {
    const source = defBranchOverride ?? defOrgRevision;
    if (!source) return;
    setOvMax(source.maxValue);
    setOvReqReason(source.requiresReason);
    setOvReqApproval(source.requiresApprovalRef);
    setOvAllowManual(source.allowManualEntry);
    setOvFrom(source.effectiveFrom);
    setOvUntil(source.effectiveUntil ?? '');
    setOvReason('');
  };

  return (
    <section
      aria-label={heading}
      className="space-y-5 rounded-md border border-border bg-card p-5 text-foreground"
    >
      <header className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">{heading}</h2>
            <p className="text-sm text-muted-foreground">
              {organizationName} · Selected branch: {branchName(selectedBranchId)}
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              className={BUTTON_PRIMARY}
              onClick={() => {
                setShowCreate(v => {
                  const next = !v;
                  if (next) setNewFrom(currentUtcIso());
                  return next;
                });
              }}
            >
              {showCreate ? 'Close form' : 'New discount definition'}
            </button>
          )}
        </div>
        <p
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Isolated draft preview — Q08/Q09 financial validation pending. No stacking, tax ordering, rounding, or live discount enforcement is active.
        </p>
      </header>

      <nav aria-label="Discount Master sections" className="flex flex-wrap gap-2">
        {([
          ['definitions', 'Definitions & effective preview'],
          ['override', 'Branch overrides'],
          ['restrictions', `Employee restrictions (${defRestrictions.length})`],
          ['audit', `Audit history (${auditLog.length})`],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            className={tab === id ? BUTTON_PRIMARY : BUTTON_SECONDARY}
            onClick={() => {
              setTab(id);
              setFeedback(null);
              if (id === 'override') seedOverrideForm();
            }}
          >
            {label}
          </button>
        ))}
      </nav>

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

      {showCreate && canManage && (
        <div className="space-y-3 rounded border border-primary/40 bg-background p-4">
          <h3 className="text-base font-semibold">Create discount definition (zero defaults)</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold">
              <span>Code (immutable)</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm uppercase" value={newCode} onChange={e => setNewCode(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Kind</span>
              <select
                className="rounded border border-border bg-card px-3 py-2 text-sm"
                value={newKind}
                onChange={e => {
                  const next = e.target.value as DiscountKind;
                  setNewKind(next);
                  setNewUnit(next === 'PERCENTAGE' ? 'PERCENT' : '');
                }}
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED_AMOUNT">Fixed amount</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Name</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={newName} onChange={e => setNewName(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Max value</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" inputMode="decimal" value={newMax} onChange={e => setNewMax(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Unit</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" value={newUnit} onChange={e => setNewUnit(e.target.value)} placeholder={newKind === 'PERCENTAGE' ? 'PERCENT' : 'Currency code'} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Branch override mode</span>
              <select className="rounded border border-border bg-card px-3 py-2 text-sm" value={newMode} onChange={e => setNewMode(e.target.value as OverrideMode)}>
                <option value="LOCKED">Locked</option>
                <option value="TIGHTEN_ONLY">Tighten only</option>
                <option value="BOUNDED_REPLACEMENT">Bounded replacement</option>
              </select>
            </label>
            <div className="grid gap-1 text-xs font-semibold">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={newFromId}>Effective from (UTC)</label>
                <button type="button" className="cursor-pointer font-normal text-primary underline" onClick={() => setNewFrom(currentUtcIso())}>
                  Use now
                </button>
              </div>
              <input id={newFromId} className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" placeholder="YYYY-MM-DDTHH:MM:SSZ" value={newFrom} onChange={e => setNewFrom(e.target.value)} />
            </div>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Effective until (UTC, optional)</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" value={newUntil} onChange={e => setNewUntil(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Reason</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={newReason} onChange={e => setNewReason(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2"><input type="checkbox" checked={newReqReason} onChange={e => setNewReqReason(e.target.checked)} />Require reason</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={newReqApproval} onChange={e => setNewReqApproval(e.target.checked)} />Require approval ref</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={newAllowManual} onChange={e => setNewAllowManual(e.target.checked)} />Allow manual entry</label>
          </div>
          <button type="button" className={BUTTON_PRIMARY} disabled={busy} onClick={() => void submitCreate()}>
            Save discount definition
          </button>
        </div>
      )}

      {tab === 'definitions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs font-semibold">
              <span>Search definitions</span>
              <input
                type="search"
                className="rounded border border-border bg-background px-3 py-2 text-sm"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Code or name"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Kind</span>
              <select className="rounded border border-border bg-background px-3 py-2 text-sm" value={kindFilter} onChange={e => setKindFilter(e.target.value as 'ALL' | DiscountKind)}>
                <option value="ALL">All kinds</option>
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED_AMOUNT">Fixed amount</option>
              </select>
            </label>
          </div>

          {filteredDefs.length === 0 ? (
            <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
              No discount definitions match your filters.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-background">
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Kind</th>
                    <th className="px-3 py-2 text-right">Org max</th>
                    <th className="px-3 py-2">Override policy</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDefs.map(d => (
                    <tr key={d.definitionId} className={`border-b border-border last:border-b-0 ${activeDef?.definitionId === d.definitionId ? 'bg-sky-50' : ''}`}>
                      <td className="px-3 py-2 font-mono font-semibold">{d.code}</td>
                      <td className="px-3 py-2">{d.latestName}</td>
                      <td className="px-3 py-2 text-xs">{describeDiscountKind(d.kind)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{d.orgMaxValue} {d.unit}</td>
                      <td className="px-3 py-2 text-xs">{describeOverrideMode(d.overrideMode)}</td>
                      <td className="px-3 py-2">
                        <button type="button" className={BUTTON_SECONDARY} onClick={() => onSelectDefinition?.(d.definitionId)}>
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {defOrgRevision && (
            <article className="space-y-3 rounded border border-border bg-background p-4">
              <h3 className="text-base font-semibold">Effective-limit preview · {defOrgRevision.code}</h3>
              <div className="flex flex-wrap gap-3">
                <div className="grid gap-1 text-xs font-semibold">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={previewTimeId}>Event time (UTC)</label>
                    <button type="button" className="cursor-pointer font-normal text-primary underline" onClick={() => setPreviewEventTime(currentUtcIso())}>
                      Use now
                    </button>
                  </div>
                  <input id={previewTimeId} className="rounded border border-border bg-card px-3 py-1.5 text-sm font-mono" placeholder="YYYY-MM-DDTHH:MM:SSZ" value={previewEventTime} onChange={e => setPreviewEventTime(e.target.value)} />
                </div>
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Employee</span>
                  <select className="rounded border border-border bg-card px-3 py-1.5 text-sm" value={previewEmployeeId} onChange={e => setPreviewEmployeeId(e.target.value)}>
                    <option value="">Baseline (no employee restriction)</option>
                    {employees.map(emp => (
                      <option key={emp.membershipId} value={emp.membershipId}>{emp.displayName}</option>
                    ))}
                  </select>
                </label>
              </div>
              {effectivePreview && !effectivePreview.ok && (
                <p role="alert" className="rounded border border-destructive/40 bg-red-50 px-3 py-2 text-xs text-destructive">
                  ✕ {effectivePreview.error}
                </p>
              )}
              {effectivePreview?.ok && (
                <dl className="grid gap-3 rounded border border-border bg-card p-3 text-sm sm:grid-cols-2 md:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">Branch status</dt>
                    <dd className="font-semibold">
                      {effectivePreview.inheritanceStatus === 'OVERRIDDEN' ? '◆ Branch override' : '○ Inherited from org'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Effective ceiling</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {effectivePreview.maxValue} {effectivePreview.unit}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Entry modes</dt>
                    <dd className="text-xs font-mono">{effectivePreview.entryModes?.join(', ')}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Required checks</dt>
                    <dd className="text-xs font-mono">{effectivePreview.requiredChecks?.join(', ')}</dd>
                  </div>
                </dl>
              )}
            </article>
          )}
        </div>
      )}

      {tab === 'override' && defOrgRevision && (
        <div className="space-y-4 rounded border border-border bg-background p-4">
          <h3 className="text-base font-semibold">
            Branch override for {defOrgRevision.code} · {branchName(selectedBranchId)}
          </h3>
          <p className="text-xs text-muted-foreground">
            Parent org rev #{defOrgRevision.revision}: max {defOrgRevision.maxValue} {defOrgRevision.unit} · {describeOverrideMode(defOrgRevision.overrideMode)}
          </p>
          {defOrgRevision.overrideMode === 'LOCKED' ? (
            <p role="alert" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-sm text-[#92400E]">
              ! Parent organization revision locks branch overrides. Create a new org revision allowing overrides first.
            </p>
          ) : canManage ? (
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-3">
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Override max value ({defOrgRevision.unit})</span>
                  <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" inputMode="decimal" value={ovMax} onChange={e => setOvMax(e.target.value)} />
                </label>
                <div className="grid gap-1 text-xs font-semibold">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={ovFromId}>Effective from (UTC)</label>
                    <button type="button" className="cursor-pointer font-normal text-primary underline" onClick={() => setOvFrom(currentUtcIso())}>
                      Use now
                    </button>
                  </div>
                  <input id={ovFromId} className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" placeholder="YYYY-MM-DDTHH:MM:SSZ" value={ovFrom} onChange={e => setOvFrom(e.target.value)} />
                </div>
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Effective until (UTC, optional)</span>
                  <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" value={ovUntil} onChange={e => setOvUntil(e.target.value)} />
                </label>
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-2"><input type="checkbox" checked={ovReqReason} onChange={e => setOvReqReason(e.target.checked)} />Require reason</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={ovReqApproval} onChange={e => setOvReqApproval(e.target.checked)} />Require approval ref</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={ovAllowManual} onChange={e => setOvAllowManual(e.target.checked)} />Allow manual entry</label>
              </div>
              <label className="grid gap-1 text-xs font-semibold">
                <span>Override reason</span>
                <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={ovReason} onChange={e => setOvReason(e.target.value)} />
              </label>
              <button type="button" className={BUTTON_PRIMARY} disabled={busy || !onSaveRevision} onClick={() => void submitBranchOverride()}>
                Save branch override
              </button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Read-only view. Permission required to edit branch overrides.</p>
          )}
        </div>
      )}

      {tab === 'restrictions' && defOrgRevision && (
        <div className="space-y-4">
          {canRestrict && (
            <div className="space-y-3 rounded border border-border bg-background p-4">
              <h3 className="text-base font-semibold">Add employee ceiling restriction · {defOrgRevision.code}</h3>
              <div className="grid gap-3 md:grid-cols-4">
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Employee</span>
                  <select className="rounded border border-border bg-card px-3 py-2 text-sm" value={resEmp} onChange={e => setResEmp(e.target.value)}>
                    {employees.map(emp => (
                      <option key={emp.membershipId} value={emp.membershipId}>{emp.displayName}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Scope</span>
                  <select className="rounded border border-border bg-card px-3 py-2 text-sm" value={resScope} onChange={e => setResScope(e.target.value as 'BRANCH' | 'ORGANIZATION')}>
                    <option value="BRANCH">Selected branch</option>
                    <option value="ORGANIZATION">Organization-wide</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Ceiling ({defOrgRevision.unit})</span>
                  <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" inputMode="decimal" value={resCeiling} onChange={e => setResCeiling(e.target.value)} />
                </label>
                <div className="grid gap-1 text-xs font-semibold">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={resValidFromId}>Valid from (UTC)</label>
                    <button type="button" className="cursor-pointer font-normal text-primary underline" onClick={() => setResValidFrom(currentUtcIso())}>
                      Use now
                    </button>
                  </div>
                  <input id={resValidFromId} className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" placeholder="YYYY-MM-DDTHH:MM:SSZ" value={resValidFrom} onChange={e => setResValidFrom(e.target.value)} />
                </div>
                <label className="grid gap-1 text-xs font-semibold">
                  <span>Valid until (UTC, optional)</span>
                  <input className="rounded border border-border bg-card px-3 py-2 text-sm font-mono" placeholder="Open-ended" value={resValidUntil} onChange={e => setResValidUntil(e.target.value)} />
                </label>
                <label className="grid gap-1 text-xs font-semibold md:col-span-2">
                  <span>Reason</span>
                  <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={resReason} onChange={e => setResReason(e.target.value)} />
                </label>
              </div>
              <button type="button" className={BUTTON_PRIMARY} disabled={busy || !onAddRestriction} onClick={() => void submitRestriction()}>
                Apply restriction
              </button>
            </div>
          )}

          {defRestrictions.length === 0 ? (
            <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
              No employee-level restrictions recorded for this discount.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-background">
                    <th className="px-3 py-2">Employee</th>
                    <th className="px-3 py-2">Scope</th>
                    <th className="px-3 py-2">Rule</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2">Status</th>
                    {canRestrict && <th className="px-3 py-2">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {defRestrictions.map(r => (
                    <tr key={r.id} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2">{r.employeeName}</td>
                      <td className="px-3 py-2 text-xs">{branchName(r.branchId)}</td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {r.kind === 'CEILING' ? `<= ${r.ceiling} ${r.unit}` : `${r.kind}: ${r.items?.join(', ')}`}
                      </td>
                      <td className="px-3 py-2 text-xs">{r.reason}</td>
                      <td className="px-3 py-2 text-xs font-semibold">{r.revoked ? 'Revoked' : 'Active'}</td>
                      {canRestrict && (
                        <td className="px-3 py-2">
                          {!r.revoked && onRevokeRestriction && (
                            revokingId === r.id ? (
                              <div className="flex flex-wrap gap-1.5">
                                <input
                                  aria-label="Revocation reason"
                                  className="rounded border border-border bg-background px-2 py-1 text-xs"
                                  placeholder="Reason to revoke"
                                  value={revokeReason}
                                  onChange={e => setRevokeReason(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className={BUTTON_PRIMARY}
                                  disabled={busy || !revokeReason.trim()}
                                  onClick={async () => {
                                    if (busy || !revokeReason.trim()) return;
                                    setBusy(true);
                                    try {
                                      const res = await onRevokeRestriction(r.id, revokeReason.trim());
                                      setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
                                      if (res.ok) {
                                        setRevokingId(null);
                                        setRevokeReason('');
                                      }
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                >
                                  Confirm
                                </button>
                                <button type="button" className={BUTTON_SECONDARY} onClick={() => { setRevokingId(null); setRevokeReason(''); }}>
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className={BUTTON_SECONDARY}
                                disabled={busy}
                                onClick={() => { setRevokingId(r.id); setRevokeReason(''); }}
                              >
                                Revoke
                              </button>
                            )
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="overflow-x-auto rounded border border-border">
          {auditLog.length === 0 ? (
            <p role="status" className="p-4 text-sm text-muted-foreground">No audit entries recorded.</p>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-background">
                  <th className="px-3 py-2">Timestamp (UTC)</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLog.map(entry => (
                  <tr key={entry.id} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{entry.createdAt}</td>
                    <td className="px-3 py-2 font-mono text-xs font-semibold">{entry.action}</td>
                    <td className="px-3 py-2 text-xs">{branchName(entry.branchId)}</td>
                    <td className="px-3 py-2 text-xs">{entry.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}

'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CommercialApiError } from '@/features/price-draft-preview/api';
import {
  createDiscountSchema,
  currentUtcIso,
  describeDiscountKind,
  describeOverrideMode,
  discountRevisionSchema,
  utcTimestampSchema,
} from './logic';
import type { DiscountKind, OverrideMode } from './types';
import {
  createDiscountDraft,
  fetchDiscountAudit,
  fetchDiscountBranches,
  fetchDiscountHistory,
  fetchDiscounts,
  formatDiscountError,
  previewEffectiveDiscount,
  reviseDiscountDraft,
  type DiscountEffectivePreviewDto,
} from './api';

export interface LiveDiscountMasterProps {
  organizationName: string;
  branchId: string;
  branchName: string;
  revision: string;
  canManageOrg: boolean;
  canManageBranch: boolean;
  onAccessLoss?: () => void;
}

const INPUT_CLASS =
  'w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const BTN_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-60';
const BTN_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';

export function LiveDiscountMaster({
  organizationName,
  branchId,
  branchName,
  revision,
  canManageOrg,
  canManageBranch,
  onAccessLoss,
}: LiveDiscountMasterProps) {
  const client = useQueryClient();
  const newFromId = useId();
  const revFromId = useId();
  const previewTimeId = useId();
  const [tab, setTab] = useState<'definitions' | 'override' | 'preview' | 'audit'>('definitions');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [pendingSeedScope, setPendingSeedScope] = useState<'ORG' | 'BRANCH' | null>(null);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newKind, setNewKind] = useState<DiscountKind>('PERCENTAGE');
  const [newName, setNewName] = useState('');
  const [newMax, setNewMax] = useState('');
  const [newMaxOverride, setNewMaxOverride] = useState('');
  const [newUnit, setNewUnit] = useState('PERCENT');
  const [newMode, setNewMode] = useState<OverrideMode>('LOCKED');
  const [newReqReason, setNewReqReason] = useState(true);
  const [newReqApproval, setNewReqApproval] = useState(false);
  const [newAllowManual, setNewAllowManual] = useState(true);
  const [newFrom, setNewFrom] = useState(() => currentUtcIso());
  const [newUntil, setNewUntil] = useState('');
  const [newEligible, setNewEligible] = useState<string[]>([]);
  const [newReason, setNewReason] = useState('');

  // Revision / branch override form
  const [revScope, setRevScope] = useState<'ORG' | 'BRANCH'>(canManageOrg ? 'ORG' : 'BRANCH');
  const [revName, setRevName] = useState('');
  const [revMax, setRevMax] = useState('');
  const [revMaxOverride, setRevMaxOverride] = useState('');
  const [revMode, setRevMode] = useState<OverrideMode>('TIGHTEN_ONLY');
  const [revReqReason, setRevReqReason] = useState(true);
  const [revReqApproval, setRevReqApproval] = useState(false);
  const [revAllowManual, setRevAllowManual] = useState(true);
  const [revFrom, setRevFrom] = useState('');
  const [revUntil, setRevUntil] = useState('');
  const [revEligible, setRevEligible] = useState<string[]>([]);
  const [revReason, setRevReason] = useState('');

  // Preview state
  const [previewTime, setPreviewTime] = useState(() => currentUtcIso());
  const [previewMembership, setPreviewMembership] = useState('');
  const [previewOp, setPreviewOp] = useState('discount.apply');
  const [previewResult, setPreviewResult] = useState<DiscountEffectivePreviewDto | null>(null);

  const pendingKey = useRef<{ fp: string; key: string } | null>(null);

  const defsQuery = useQuery({
    queryKey: ['discount-drafts', revision, 'list'],
    queryFn: ({ signal }) => fetchDiscounts(revision, signal),
    gcTime: 0,
  });
  const branchesQuery = useQuery({
    queryKey: ['discount-drafts', revision, 'branches'],
    queryFn: ({ signal }) => fetchDiscountBranches(revision, signal),
    gcTime: 0,
  });

  const defs = defsQuery.data ?? [];
  const filteredDefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return defs.filter(d => !q || d.code.toLowerCase().includes(q) || d.latestName.toLowerCase().includes(q));
  }, [defs, search]);

  const activeDef = defs.find(d => d.definitionId === selectedId) ?? defs[0] ?? null;

  const orgHistoryQuery = useQuery({
    queryKey: ['discount-drafts', revision, 'history', activeDef?.definitionId, 'org'],
    enabled: activeDef != null,
    queryFn: ({ signal }) => fetchDiscountHistory(revision, activeDef!.definitionId, null, signal),
    gcTime: 0,
  });
  const branchHistoryQuery = useQuery({
    queryKey: ['discount-drafts', revision, 'history', activeDef?.definitionId, branchId],
    enabled: activeDef != null,
    queryFn: ({ signal }) => fetchDiscountHistory(revision, activeDef!.definitionId, branchId, signal),
    gcTime: 0,
  });
  const auditQuery = useQuery({
    queryKey: ['discount-drafts', revision, 'audit', activeDef?.definitionId],
    enabled: activeDef != null && tab === 'audit',
    queryFn: ({ signal }) => fetchDiscountAudit(revision, activeDef!.definitionId, signal),
    gcTime: 0,
  });

  const anyError = defsQuery.error ?? branchesQuery.error ?? orgHistoryQuery.error ?? branchHistoryQuery.error ?? auditQuery.error;
  if (anyError instanceof CommercialApiError && [401, 423].includes(anyError.status)) {
    onAccessLoss?.();
  }

  const refreshAll = async () => {
    await client.invalidateQueries({ queryKey: ['discount-drafts', revision] });
  };

  const latestOrgRev = orgHistoryQuery.data?.items[0] ?? null;
  const latestBranchRev = branchHistoryQuery.data?.items[0] ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setNotice(null);
    const parsed = createDiscountSchema.safeParse({
      code: newCode,
      kind: newKind,
      name: newName,
      maxValue: newMax,
      maxOverrideValue: newMode === 'BOUNDED_REPLACEMENT' ? newMaxOverride : null,
      unit: newKind === 'PERCENTAGE' ? 'PERCENT' : newUnit,
      overrideMode: newMode,
      requiresReason: newReqReason,
      requiresApprovalRef: newReqApproval,
      allowManualEntry: newAllowManual,
      effectiveFrom: newFrom,
      effectiveUntil: newUntil,
      reason: newReason,
    });
    if (!parsed.success) {
      setNotice({ kind: 'error', text: parsed.error.issues.map(i => i.message).join(' ') });
      return;
    }
    setBusy(true);
    const body = {
      code: parsed.data.code,
      kind: parsed.data.kind,
      name: parsed.data.name,
      active: true,
      maxValue: parsed.data.maxValue,
      maxOverrideValue: newMode === 'BOUNDED_REPLACEMENT' ? newMaxOverride.trim() : null,
      unit: parsed.data.unit,
      overrideMode: parsed.data.overrideMode,
      requiresReason: parsed.data.requiresReason,
      requiresApprovalRef: parsed.data.requiresApprovalRef,
      allowManualEntry: parsed.data.allowManualEntry,
      effectiveFrom: parsed.data.effectiveFrom,
      effectiveUntil: parsed.data.effectiveUntil || null,
      eligibleBranches: newMode === 'LOCKED' ? [] : newEligible,
      reason: parsed.data.reason,
    };
    const fp = JSON.stringify({ op: 'create', body });
    if (pendingKey.current?.fp !== fp) pendingKey.current = { fp, key: crypto.randomUUID() };
    try {
      const saved = await createDiscountDraft(revision, pendingKey.current.key, body);
      pendingKey.current = null;
      setShowCreate(false);
      setNewCode('');
      setNewName('');
      setNewMax('');
      setNewMaxOverride('');
      setNewFrom(currentUtcIso());
      setNewUntil('');
      setNewEligible([]);
      setNewReason('');
      setPreviewResult(null);
      await refreshAll();
      setSelectedId(saved.definitionId);
      setNotice({ kind: 'success', text: `Created discount definition ${body.code} (revision #${saved.revision}).` });
    } catch (err) {
      if (err instanceof CommercialApiError && err.status === 409) pendingKey.current = null;
      setNotice({ kind: 'error', text: formatDiscountError(err) });
    } finally {
      setBusy(false);
    }
  };

  const seedRevisionForm = (scope: 'ORG' | 'BRANCH') => {
    setRevScope(scope);
    if (!latestOrgRev) {
      setPendingSeedScope(scope);
      return;
    }
    setPendingSeedScope(null);
    const source = scope === 'BRANCH' && latestBranchRev ? latestBranchRev : latestOrgRev;
    setRevName(source.name);
    setRevMax(source.maxValue);
    setRevMaxOverride(scope === 'ORG' ? (latestOrgRev.maxOverrideValue ?? '') : '');
    setRevMode(scope === 'ORG' ? latestOrgRev.overrideMode : 'LOCKED');
    setRevReqReason(source.requiresReason);
    setRevReqApproval(source.requiresApprovalRef);
    setRevAllowManual(source.allowManualEntry);
    setRevFrom(source.effectiveFrom);
    setRevUntil(source.effectiveUntil ?? '');
    setRevEligible(scope === 'ORG' ? [...latestOrgRev.eligibleBranches] : []);
    setRevReason('');
  };

  useEffect(() => {
    if (pendingSeedScope && latestOrgRev) {
      seedRevisionForm(pendingSeedScope);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSeedScope, latestOrgRev, latestBranchRev]);

  const handleRevise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDef || !latestOrgRev || busy) return;
    setNotice(null);
    const isBranch = revScope === 'BRANCH';
    const parsed = discountRevisionSchema.safeParse({
      kind: latestOrgRev.kind,
      name: revName,
      active: true,
      maxValue: revMax,
      maxOverrideValue: !isBranch && revMode === 'BOUNDED_REPLACEMENT' ? revMaxOverride : null,
      unit: latestOrgRev.unit,
      overrideMode: isBranch ? 'LOCKED' : revMode,
      requiresReason: revReqReason,
      requiresApprovalRef: revReqApproval,
      allowManualEntry: revAllowManual,
      effectiveFrom: revFrom,
      effectiveUntil: revUntil,
      reason: revReason,
      isBranchOverride: isBranch,
      eligibleBranches: isBranch || revMode === 'LOCKED' ? [] : revEligible,
    });
    if (!parsed.success) {
      setNotice({ kind: 'error', text: parsed.error.issues.map(i => i.message).join(' ') });
      return;
    }
    if (!isBranch && revMode === 'BOUNDED_REPLACEMENT' && !revMaxOverride.trim()) {
      setNotice({ kind: 'error', text: 'Provide a nonnegative plain decimal override ceiling for BOUNDED_REPLACEMENT.' });
      return;
    }
    setBusy(true);
    const body = {
      expectedRevision: isBranch ? (latestBranchRev?.revision ?? 0) : latestOrgRev.revision,
      branchId: isBranch ? branchId : null,
      parentRevision: isBranch ? latestOrgRev.id : null,
      name: parsed.data.name,
      active: true,
      maxValue: parsed.data.maxValue,
      maxOverrideValue: !isBranch && revMode === 'BOUNDED_REPLACEMENT' ? revMaxOverride.trim() : null,
      unit: latestOrgRev.unit,
      overrideMode: isBranch ? 'LOCKED' : revMode,
      requiresReason: parsed.data.requiresReason,
      requiresApprovalRef: parsed.data.requiresApprovalRef,
      allowManualEntry: parsed.data.allowManualEntry,
      effectiveFrom: parsed.data.effectiveFrom,
      effectiveUntil: parsed.data.effectiveUntil || null,
      eligibleBranches: isBranch || revMode === 'LOCKED' ? [] : revEligible,
      reason: parsed.data.reason,
    };
    const fp = JSON.stringify({ op: 'revise', def: activeDef.definitionId, body });
    if (pendingKey.current?.fp !== fp) pendingKey.current = { fp, key: crypto.randomUUID() };
    try {
      const saved = await reviseDiscountDraft(revision, pendingKey.current.key, activeDef.definitionId, body);
      pendingKey.current = null;
      setRevReason('');
      await refreshAll();
      setNotice({
        kind: 'success',
        text: isBranch
          ? `Saved branch override revision #${saved.revision} for ${branchName}.`
          : `Saved organization revision #${saved.revision}.`,
      });
    } catch (err) {
      if (err instanceof CommercialApiError && err.status === 409) pendingKey.current = null;
      setNotice({ kind: 'error', text: formatDiscountError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDef || !latestOrgRev || previewBusy) return;
    setNotice(null);
    const parsedTime = utcTimestampSchema.safeParse(previewTime);
    if (!parsedTime.success) {
      setNotice({ kind: 'error', text: parsedTime.error.issues[0]?.message ?? 'Invalid UTC event time.' });
      return;
    }
    setPreviewBusy(true);
    try {
      const res = await previewEffectiveDiscount(revision, activeDef.definitionId, {
        branchId,
        orgRevisionId: latestOrgRev.id,
        branchOverrideRevisionId: latestBranchRev?.id ?? null,
        membershipId: previewMembership.trim() || null,
        operationCode: previewMembership.trim() ? previewOp.trim() : null,
        eventTime: parsedTime.data,
      });
      setPreviewResult(res);
    } catch (err) {
      setPreviewResult(null);
      setNotice({ kind: 'error', text: formatDiscountError(err) });
    } finally {
      setPreviewBusy(false);
    }
  };

  const branches = branchesQuery.data ?? [];

  return (
    <section className="space-y-4 rounded-md border border-border bg-card p-5">
      <header className="space-y-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold">Discount Master (draft)</h2>
            <p className="text-sm text-muted-foreground">
              {organizationName} · {branchName}. Draft policy definitions only; operational discount stacking and tax ordering remain disabled.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManageOrg && (
              <button
                type="button"
                className={BTN_PRIMARY}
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
            <button type="button" className={BTN_SECONDARY} onClick={() => void refreshAll()}>
              Reload
            </button>
          </div>
        </div>
        <p role="note" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]">
          Employee-specific discount restrictions (add/revoke) are managed in <strong>Administration → Employees</strong> with <code>discount.restrict</code> and fresh MFA verification.
        </p>
      </header>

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
          {formatDiscountError(anyError)}
        </p>
      )}

      {showCreate && canManageOrg && (
        <form onSubmit={e => void handleCreate(e)} className="rounded-md border border-border bg-background p-4">
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
            <legend className="sr-only">New discount definition</legend>
          <label className="space-y-1 text-xs font-semibold">
            Code
            <input className={INPUT_CLASS} required maxLength={24} value={newCode} onChange={e => setNewCode(e.target.value)} placeholder="PROMO_PCT" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Kind
            <select
              className={INPUT_CLASS}
              value={newKind}
              onChange={e => {
                const k = e.target.value as DiscountKind;
                setNewKind(k);
                setNewUnit(k === 'PERCENTAGE' ? 'PERCENT' : '');
              }}
            >
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED_AMOUNT">Fixed amount</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Name
            <input className={INPUT_CLASS} required maxLength={160} value={newName} onChange={e => setNewName(e.target.value)} placeholder="Draft discount policy" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Org default max value
            <input className={INPUT_CLASS} required value={newMax} onChange={e => setNewMax(e.target.value)} placeholder="10.00" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Unit
            <input className={INPUT_CLASS} required maxLength={16} value={newKind === 'PERCENTAGE' ? 'PERCENT' : newUnit} disabled={newKind === 'PERCENTAGE'} onChange={e => setNewUnit(e.target.value)} placeholder="e.g. INR" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Branch override policy
            <select className={INPUT_CLASS} value={newMode} onChange={e => setNewMode(e.target.value as OverrideMode)}>
              <option value="LOCKED">LOCKED</option>
              <option value="TIGHTEN_ONLY">TIGHTEN_ONLY</option>
              <option value="BOUNDED_REPLACEMENT">BOUNDED_REPLACEMENT</option>
            </select>
          </label>
          {newMode === 'BOUNDED_REPLACEMENT' && (
            <label className="space-y-1 text-xs font-semibold">
              Org max override ceiling (required)
              <input className={INPUT_CLASS} required value={newMaxOverride} onChange={e => setNewMaxOverride(e.target.value)} placeholder="Must be >= default max" />
            </label>
          )}
          <div className="space-y-1 text-xs font-semibold">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={newFromId}>Effective from (UTC ISO)</label>
              <button
                type="button"
                className="cursor-pointer font-normal text-primary underline"
                onClick={() => setNewFrom(currentUtcIso())}
              >
                Use now
              </button>
            </div>
            <input
              id={newFromId}
              className={INPUT_CLASS}
              required
              placeholder="YYYY-MM-DDTHH:MM:SSZ"
              value={newFrom}
              onChange={e => setNewFrom(e.target.value)}
            />
            <span className="block font-normal text-muted-foreground">
              Defaults to current UTC time when opened; edit explicitly if scheduling another time.
            </span>
          </div>
          <label className="space-y-1 text-xs font-semibold">
            Effective until (optional UTC ISO)
            <input className={INPUT_CLASS} value={newUntil} onChange={e => setNewUntil(e.target.value)} placeholder="Open-ended" />
          </label>
          <div className="flex flex-wrap items-center gap-4 text-xs sm:col-span-3">
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={newReqReason} onChange={e => setNewReqReason(e.target.checked)} /> Require reason</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={newReqApproval} onChange={e => setNewReqApproval(e.target.checked)} /> Require approval ref</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={newAllowManual} onChange={e => setNewAllowManual(e.target.checked)} /> Allow manual entry</label>
          </div>
          {newMode !== 'LOCKED' && branches.length > 0 && (
            <fieldset className="sm:col-span-3">
              <legend className="text-xs font-semibold">Eligible branches for overrides</legend>
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                {branches.map(b => (
                  <label key={b.id} className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={newEligible.includes(b.id)} onChange={e => setNewEligible(prev => e.target.checked ? [...prev, b.id] : prev.filter(id => id !== b.id))} />
                    <span>{b.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="space-y-1 text-xs font-semibold sm:col-span-3">
            Reason
            <input className={INPUT_CLASS} required maxLength={500} value={newReason} onChange={e => setNewReason(e.target.value)} />
          </label>
          <div className="sm:col-span-3">
            <button type="submit" disabled={busy} className={BTN_PRIMARY}>{busy ? 'Saving…' : 'Create discount'}</button>
          </div>
          </fieldset>
        </form>
      )}

      <nav className="flex flex-wrap gap-2" aria-label="Discount Master tabs">
        {([['definitions', 'Definitions'], ['override', 'Revise / Override'], ['preview', 'Effective preview'], ['audit', 'Audit history']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${tab === id ? 'border-primary bg-sky-50' : 'border-border bg-background'}`}
            onClick={() => {
              setTab(id);
              if (id === 'override') seedRevisionForm(canManageOrg ? 'ORG' : 'BRANCH');
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'definitions' && (
        <div className="space-y-3">
          <input
            type="search"
            aria-label="Search discounts"
            className="max-w-sm rounded border border-border bg-background px-3 py-1.5 text-sm"
            placeholder="Search by code or name…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {defsQuery.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">Loading discount definitions…</p>
          ) : filteredDefs.length === 0 ? (
            <p className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">No discount definitions configured yet.</p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-background">
                  <tr className="border-b border-border">
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Kind</th>
                    <th className="px-3 py-2">Org max</th>
                    <th className="px-3 py-2">Override ceiling</th>
                    <th className="px-3 py-2">Mode</th>
                    <th className="px-3 py-2">Rev</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDefs.map(d => (
                    <tr
                      key={d.definitionId}
                      onClick={() => {
                        setSelectedId(d.definitionId);
                        setPreviewResult(null);
                        setNotice(null);
                      }}
                      className={`cursor-pointer border-b border-border last:border-b-0 ${activeDef?.definitionId === d.definitionId ? 'bg-sky-50' : 'hover:bg-background'}`}
                    >
                      <td className="px-3 py-2 font-mono font-semibold">{d.code}</td>
                      <td className="px-3 py-2">{d.latestName}</td>
                      <td className="px-3 py-2">{describeDiscountKind(d.kind)}</td>
                      <td className="px-3 py-2 tabular-nums">{d.orgMaxValue} {d.unit}</td>
                      <td className="px-3 py-2 tabular-nums">{d.maxOverrideValue != null ? `${d.maxOverrideValue} ${d.unit}` : '—'}</td>
                      <td className="px-3 py-2 text-xs">{describeOverrideMode(d.overrideMode)}</td>
                      <td className="px-3 py-2 tabular-nums">r{d.latestOrgRevision}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {activeDef && (orgHistoryQuery.data?.items.length ?? 0) > 0 && (
            <div className="space-y-2 rounded border border-border bg-background p-3 text-xs">
              <h3 className="font-semibold">Revision history — {activeDef.code}</h3>
              <ul className="space-y-1">
                {orgHistoryQuery.data!.items.map(r => (
                  <li key={r.id}>
                    <strong>Org r{r.revision}</strong> · max {r.maxValue} {r.unit}
                    {r.maxOverrideValue != null ? ` (override ceiling ${r.maxOverrideValue} ${r.unit})` : ''}
                    {' · '}{r.overrideMode} · {r.effectiveFrom} → {r.effectiveUntil ?? 'Open-ended'} · {r.reason}
                  </li>
                ))}
                {(branchHistoryQuery.data?.items ?? []).map(r => (
                  <li key={r.id}>
                    <strong>Branch ({branchName}) r{r.revision}</strong> · max {r.maxValue} {r.unit} · {r.effectiveFrom} → {r.effectiveUntil ?? 'Open-ended'} · {r.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === 'override' && (
        activeDef && latestOrgRev ? (
          <form onSubmit={e => void handleRevise(e)} className="rounded border border-border bg-background p-4">
            <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
              <legend className="sr-only">Revise or override discount definition</legend>
            <div className="text-xs sm:col-span-3">
              Editing <strong>{activeDef.code}</strong> · Org r{latestOrgRev.revision} ({latestOrgRev.overrideMode}, max {latestOrgRev.maxValue} {latestOrgRev.unit}
              {latestOrgRev.maxOverrideValue != null ? `, override ceiling ${latestOrgRev.maxOverrideValue} ${latestOrgRev.unit}` : ''})
            </div>
            <label className="space-y-1 text-xs font-semibold">
              Target scope
              <select className={INPUT_CLASS} value={revScope} onChange={e => seedRevisionForm(e.target.value as 'ORG' | 'BRANCH')}>
                {canManageOrg && <option value="ORG">Organization default</option>}
                {canManageBranch && <option value="BRANCH">Branch override ({branchName})</option>}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold">
              Name
              <input className={INPUT_CLASS} required maxLength={160} value={revName} onChange={e => setRevName(e.target.value)} />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              Max value ({latestOrgRev.unit})
              <input className={INPUT_CLASS} required value={revMax} onChange={e => setRevMax(e.target.value)} />
            </label>
            {revScope === 'ORG' && (
              <>
                <label className="space-y-1 text-xs font-semibold">
                  Override mode
                  <select className={INPUT_CLASS} value={revMode} onChange={e => setRevMode(e.target.value as OverrideMode)}>
                    <option value="LOCKED">LOCKED</option>
                    <option value="TIGHTEN_ONLY">TIGHTEN_ONLY</option>
                    <option value="BOUNDED_REPLACEMENT">BOUNDED_REPLACEMENT</option>
                  </select>
                </label>
                {revMode === 'BOUNDED_REPLACEMENT' && (
                  <label className="space-y-1 text-xs font-semibold">
                    Org max override ceiling
                    <input className={INPUT_CLASS} required value={revMaxOverride} onChange={e => setRevMaxOverride(e.target.value)} />
                  </label>
                )}
              </>
            )}
            <div className="space-y-1 text-xs font-semibold">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={revFromId}>Effective from (UTC ISO)</label>
                <button
                  type="button"
                  className="cursor-pointer font-normal text-primary underline"
                  onClick={() => setRevFrom(currentUtcIso())}
                >
                  Use now
                </button>
              </div>
              <input
                id={revFromId}
                className={INPUT_CLASS}
                required
                placeholder="YYYY-MM-DDTHH:MM:SSZ"
                value={revFrom}
                onChange={e => setRevFrom(e.target.value)}
              />
              <span className="block font-normal text-muted-foreground">
                Initialized from saved revision; edit explicitly to change.
              </span>
            </div>
            <label className="space-y-1 text-xs font-semibold">
              Effective until (optional)
              <input className={INPUT_CLASS} value={revUntil} onChange={e => setRevUntil(e.target.value)} />
            </label>
            <div className="flex flex-wrap items-center gap-4 text-xs sm:col-span-3">
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={revReqReason} onChange={e => setRevReqReason(e.target.checked)} /> Require reason</label>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={revReqApproval} onChange={e => setRevReqApproval(e.target.checked)} /> Require approval ref</label>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={revAllowManual} onChange={e => setRevAllowManual(e.target.checked)} /> Allow manual entry</label>
            </div>
            {revScope === 'ORG' && revMode !== 'LOCKED' && branches.length > 0 && (
              <fieldset className="sm:col-span-3">
                <legend className="text-xs font-semibold">Eligible branches</legend>
                <div className="mt-1 flex flex-wrap gap-3 text-xs">
                  {branches.map(b => (
                    <label key={b.id} className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={revEligible.includes(b.id)} onChange={e => setRevEligible(prev => e.target.checked ? [...prev, b.id] : prev.filter(id => id !== b.id))} />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="space-y-1 text-xs font-semibold sm:col-span-3">
              Reason
              <input className={INPUT_CLASS} required maxLength={500} value={revReason} onChange={e => setRevReason(e.target.value)} />
            </label>
            {(canManageOrg || canManageBranch) && (
              <div className="sm:col-span-3">
                <button type="submit" disabled={busy} className={BTN_PRIMARY}>{busy ? 'Saving…' : 'Save revision'}</button>
              </div>
            )}
            </fieldset>
          </form>
        ) : <p className="text-sm text-muted-foreground">Select or create a discount definition first.</p>
      )}

      {tab === 'preview' && activeDef && latestOrgRev && (
        <div className="space-y-3 rounded border border-border bg-background p-4">
          <form onSubmit={e => void handlePreview(e)}>
            <fieldset disabled={previewBusy} className="grid gap-3 sm:grid-cols-3">
              <legend className="sr-only">Evaluate effective discount limit</legend>
            <div className="space-y-1 text-xs font-semibold">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={previewTimeId}>Event time (UTC ISO)</label>
                <button
                  type="button"
                  className="cursor-pointer font-normal text-primary underline"
                  onClick={() => setPreviewTime(currentUtcIso())}
                >
                  Use now
                </button>
              </div>
              <input
                id={previewTimeId}
                className={INPUT_CLASS}
                required
                placeholder="YYYY-MM-DDTHH:MM:SSZ"
                value={previewTime}
                onChange={e => setPreviewTime(e.target.value)}
              />
              <span className="block font-normal text-muted-foreground">
                Defaults to current UTC time; enter another instant to preview future or historical windows.
              </span>
            </div>
            <label className="space-y-1 text-xs font-semibold">
              Employee membership ID (optional)
              <input className={INPUT_CLASS} value={previewMembership} onChange={e => setPreviewMembership(e.target.value)} placeholder="UUID" />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              Operation code
              <input className={INPUT_CLASS} value={previewOp} onChange={e => setPreviewOp(e.target.value)} />
            </label>
            <div className="sm:col-span-3">
              <button type="submit" disabled={previewBusy} className={BTN_PRIMARY}>
                {previewBusy ? 'Evaluating…' : 'Evaluate effective limit'}
              </button>
            </div>
            </fieldset>
          </form>
          {previewResult && (
            <dl className="grid gap-2 rounded border border-border bg-card p-3 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">Status</dt><dd className="font-semibold">{previewResult.inheritanceStatus}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Effective max</dt><dd className="font-semibold tabular-nums">{previewResult.maxValue} {previewResult.unit}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Org override ceiling</dt><dd className="tabular-nums">{previewResult.maxOverrideValue ?? '—'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Entry modes</dt><dd>{previewResult.entryModes.join(', ')}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Required checks</dt><dd>{previewResult.requiredChecks.join(', ')}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Applied restrictions</dt><dd className="tabular-nums">{previewResult.appliedRestrictions.length}</dd></div>
            </dl>
          )}
        </div>
      )}

      {tab === 'audit' && activeDef && (
        auditQuery.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">Loading audit history…</p>
        ) : (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-background">
              <tr className="border-b border-border">
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Scope</th>
                <th className="px-3 py-2">Entity</th>
                <th className="px-3 py-2">Details</th>
              </tr>
            </thead>
            <tbody>
              {(auditQuery.data ?? []).map(a => (
                <tr key={a.id} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2 tabular-nums">{a.createdAt}</td>
                  <td className="px-3 py-2 font-semibold">{a.action}</td>
                  <td className="px-3 py-2">{a.targetScope}</td>
                  <td className="px-3 py-2">{a.entityType}</td>
                  <td className="px-3 py-2 font-mono break-all">{a.changesJson}</td>
                </tr>
              ))}
              {auditQuery.data?.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-3 text-muted-foreground">No discount audit events recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        )
      )}
    </section>
  );
}

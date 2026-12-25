'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  detectPackageOverlaps,
  diffPackageComponents,
  packageFormSchema,
  validateUniqueTestEntries,
} from './logic';
import type {
  AvailableTestRevisionOption,
  CompositionKind,
  PackageRevisionDetailItem,
  PackageSaveResult,
  PackageSummaryItem,
} from './types';

export interface PackageMasterWorkspaceProps {
  organizationName: string;
  canEdit: boolean;
  availableTests: ReadonlyArray<AvailableTestRevisionOption>;
  packages: ReadonlyArray<PackageSummaryItem>;
  history: ReadonlyArray<PackageRevisionDetailItem>;
  selectedGroupId: string | null;
  onSelectGroup?: (groupId: string) => void;
  onSavePackage?: (input: {
    groupId: string | null;
    kind: CompositionKind;
    code: string;
    name: string;
    description: string;
    reason: string;
    components: AvailableTestRevisionOption[];
    proposedAmount: string | null;
    proposedCurrency: string | null;
  }) => Promise<PackageSaveResult> | PackageSaveResult;
  heading?: string;
}

const BUTTON_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60';
const BUTTON_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

/**
 * Isolated, props-only interactive Package & Profile Master draft workspace.
 * Enforces duplicate test prevention (both exact revision and same test identity),
 * immutable revision history, configuration previews, and read-only proposed draft prices.
 */
export function PackageMasterWorkspace({
  organizationName,
  canEdit,
  availableTests,
  packages,
  history,
  selectedGroupId,
  onSelectGroup,
  onSavePackage,
  heading = 'Package and Profile Master (draft preview)',
}: PackageMasterWorkspaceProps) {
  const [tab, setTab] = useState<'list' | 'editor' | 'preview' | 'history'>('list');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'ALL' | CompositionKind>('ALL');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Editor state
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [kind, setKind] = useState<CompositionKind>('PACKAGE');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState('');
  const [proposedAmount, setProposedAmount] = useState('');
  const [proposedCurrency, setProposedCurrency] = useState('');
  const [selectedTestRev, setSelectedTestRev] = useState('');
  const [members, setMembers] = useState<AvailableTestRevisionOption[]>([]);
  const [pendingEditGroupId, setPendingEditGroupId] = useState<string | null>(null);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter(p => {
      if (kindFilter !== 'ALL' && p.kind !== kindFilter) return false;
      if (!q) return true;
      return p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
    });
  }, [packages, search, kindFilter]);

  const activeHistory = useMemo(
    () =>
      selectedGroupId
        ? history.filter(h => h.groupId === selectedGroupId).sort((a, b) => b.revision - a.revision)
        : [],
    [history, selectedGroupId],
  );

  const latestDetail = activeHistory[0] ?? null;
  const previousDetail = activeHistory[1] ?? null;

  const revisionDiff = useMemo(
    () =>
      latestDetail && previousDetail
        ? diffPackageComponents(previousDetail.components, latestDetail.components)
        : null,
    [latestDetail, previousDetail],
  );

  const overlapWarnings = useMemo(() => {
    if (kind !== 'PACKAGE') return [];
    const others = packages
      .filter(p => p.kind === 'PACKAGE' && p.active && p.groupId !== editingGroupId)
      .map(p => {
        const latest = history
          .filter(h => h.groupId === p.groupId)
          .sort((a, b) => b.revision - a.revision)[0];
        return { code: p.code, testIds: latest ? latest.components.map(c => c.testId) : [] };
      });
    return detectPackageOverlaps(members, others);
  }, [kind, members, packages, history, editingGroupId]);

  const includedTestIds = useMemo(() => new Set(members.map(m => m.testId)), [members]);

  const openCreate = () => {
    setEditingGroupId(null);
    setKind('PACKAGE');
    setCode('');
    setName('');
    setDescription('');
    setReason('');
    setProposedAmount('');
    setProposedCurrency('');
    setMembers([]);
    setSelectedTestRev('');
    setPendingEditGroupId(null);
    setFeedback(null);
    setTab('editor');
  };

  const openEdit = (detail: PackageRevisionDetailItem) => {
    setEditingGroupId(detail.groupId);
    setKind(detail.kind);
    setCode(detail.code);
    setName(detail.name);
    setDescription(detail.description ?? '');
    setReason('');
    setProposedAmount(detail.proposedPrices[0]?.amount ?? '');
    setProposedCurrency(detail.proposedPrices[0]?.currency ?? '');
    setMembers([...detail.components]);
    setSelectedTestRev('');
    setFeedback(null);
    setTab('editor');
  };

  useEffect(() => {
    if (!pendingEditGroupId) return;
    const latest = history
      .filter(h => h.groupId === pendingEditGroupId)
      .sort((a, b) => b.revision - a.revision)[0];
    if (latest) {
      setPendingEditGroupId(null);
      openEdit(latest);
    }
  }, [pendingEditGroupId, history]);

  const addMember = () => {
    setFeedback(null);
    const candidate = availableTests.find(t => t.definitionRevision === selectedTestRev);
    if (!candidate) return;
    const error = validateUniqueTestEntries([...members, candidate]);
    if (error) {
      setFeedback({ kind: 'error', text: error });
      return;
    }
    setMembers(prev => [...prev, candidate]);
    setSelectedTestRev('');
  };

  const moveMember = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= members.length) return;
    setMembers(prev => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleSave = async () => {
    if (!canEdit || !onSavePackage || busy) return;
    setFeedback(null);
    const parsed = packageFormSchema.safeParse({
      kind,
      code,
      name,
      description,
      reason,
      proposedAmount,
      proposedCurrency,
    });
    if (!parsed.success) {
      setFeedback({ kind: 'error', text: parsed.error.issues.map(i => i.message).join(' ') });
      return;
    }
    if (parsed.data.proposedAmount && !parsed.data.proposedCurrency) {
      setFeedback({ kind: 'error', text: 'Enter a currency code for the proposed draft price.' });
      return;
    }
    const memberError = validateUniqueTestEntries(members);
    if (memberError) {
      setFeedback({ kind: 'error', text: memberError });
      return;
    }
    setBusy(true);
    try {
      const res = await onSavePackage({
        groupId: editingGroupId,
        kind: parsed.data.kind,
        code: parsed.data.code,
        name: parsed.data.name,
        description: parsed.data.description,
        reason: parsed.data.reason,
        components: members,
        proposedAmount: parsed.data.proposedAmount || null,
        proposedCurrency: parsed.data.proposedAmount ? parsed.data.proposedCurrency : null,
      });
      setFeedback({ kind: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        setReason('');
        setTab('list');
      }
    } finally {
      setBusy(false);
    }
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
            <p className="text-sm text-muted-foreground">{organizationName} · Organization scope</p>
          </div>
          {canEdit && (
            <button type="button" className={BUTTON_PRIMARY} onClick={openCreate}>
              New package or profile
            </button>
          )}
        </div>
        <p
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Isolated draft preview — proposed package prices are draft metadata only. No live pricing, billing allocation, clinical activation, or order booking is enabled.
        </p>
      </header>

      <nav aria-label="Package Master sections" className="flex flex-wrap gap-2">
        <button type="button" className={tab === 'list' ? BUTTON_PRIMARY : BUTTON_SECONDARY} onClick={() => setTab('list')}>
          Packages ({packages.length})
        </button>
        {canEdit && (
          <button type="button" className={tab === 'editor' ? BUTTON_PRIMARY : BUTTON_SECONDARY} onClick={() => setTab('editor')}>
            {editingGroupId ? `Revise ${code}` : 'Create draft'}
          </button>
        )}
        <button type="button" className={tab === 'preview' ? BUTTON_PRIMARY : BUTTON_SECONDARY} onClick={() => setTab('preview')}>
          Configuration preview
        </button>
        <button type="button" className={tab === 'history' ? BUTTON_PRIMARY : BUTTON_SECONDARY} onClick={() => setTab('history')}>
          Revision history ({activeHistory.length})
        </button>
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

      {tab === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs font-semibold">
              <span>Search packages</span>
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
              <select className="rounded border border-border bg-background px-3 py-2 text-sm" value={kindFilter} onChange={e => setKindFilter(e.target.value as 'ALL' | CompositionKind)}>
                <option value="ALL">Packages &amp; profiles</option>
                <option value="PACKAGE">Packages only</option>
                <option value="PROFILE">Profiles only</option>
              </select>
            </label>
          </div>
          {filteredPackages.length === 0 ? (
            <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
              No packages or profiles match your search.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-background">
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Kind</th>
                    <th className="px-3 py-2 text-right">Tests</th>
                    <th className="px-3 py-2 text-right">Rev</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPackages.map(pkg => (
                    <tr key={pkg.groupId} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2 font-mono font-semibold">{pkg.code}</td>
                      <td className="px-3 py-2">{pkg.name}</td>
                      <td className="px-3 py-2 text-xs">{pkg.kind}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pkg.componentCount}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">#{pkg.latestRevision}</td>
                      <td className="px-3 py-2 text-xs">{pkg.active ? 'Draft active' : 'Inactive'}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={BUTTON_SECONDARY}
                            onClick={() => {
                              onSelectGroup?.(pkg.groupId);
                              setTab('preview');
                            }}
                          >
                            Preview
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              className={BUTTON_SECONDARY}
                              onClick={() => {
                                onSelectGroup?.(pkg.groupId);
                                const latest = history
                                  .filter(h => h.groupId === pkg.groupId)
                                  .sort((a, b) => b.revision - a.revision)[0];
                                if (latest) {
                                  setPendingEditGroupId(null);
                                  openEdit(latest);
                                } else {
                                  setPendingEditGroupId(pkg.groupId);
                                }
                              }}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'editor' && canEdit && (
        <div className="space-y-4 rounded border border-border bg-background p-4">
          <h3 className="text-base font-semibold">
            {editingGroupId ? `New revision for ${code}` : 'Create package or profile draft'}
          </h3>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold">
              <span>Kind (immutable)</span>
              <select className="rounded border border-border bg-card px-3 py-2 text-sm" value={kind} disabled={editingGroupId !== null} onChange={e => setKind(e.target.value as CompositionKind)}>
                <option value="PACKAGE">Commercial package</option>
                <option value="PROFILE">Clinical profile (non-billable)</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Package code (immutable)</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm uppercase" disabled={editingGroupId !== null} value={code} onChange={e => setCode(e.target.value)} placeholder="PKG_BASIC" />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Package name</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={name} onChange={e => setName(e.target.value)} placeholder="Display name" />
            </label>
            <label className="grid gap-1 text-xs font-semibold md:col-span-2">
              <span>Description (optional)</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={description} onChange={e => setDescription(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <span>Revision reason</span>
              <input className="rounded border border-border bg-card px-3 py-2 text-sm" value={reason} onChange={e => setReason(e.target.value)} />
            </label>
          </div>

          {kind === 'PACKAGE' && (
            <div className="grid gap-3 rounded border border-border bg-card p-3 md:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold">
                <span>Proposed draft price (optional, plain decimal)</span>
                <input className="rounded border border-border bg-background px-3 py-2 text-sm font-mono" inputMode="decimal" value={proposedAmount} onChange={e => setProposedAmount(e.target.value)} placeholder="e.g. 250.0000" />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                <span>Currency code</span>
                <input className="rounded border border-border bg-background px-3 py-2 text-sm font-mono" value={proposedCurrency} onChange={e => setProposedCurrency(e.target.value)} placeholder="Currency code" />
              </label>
            </div>
          )}

          <div className="space-y-3 rounded border border-border bg-card p-3">
            <h4 className="text-sm font-semibold">Included tests from Test Master</h4>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid flex-1 gap-1 text-xs font-semibold">
                <span>Add test revision</span>
                <select className="rounded border border-border bg-background px-3 py-2 text-sm" value={selectedTestRev} onChange={e => setSelectedTestRev(e.target.value)}>
                  <option value="">Select a Test Master revision…</option>
                  {availableTests.map(t => {
                    const dup = includedTestIds.has(t.testId);
                    return (
                      <option key={t.definitionRevision} value={t.definitionRevision} disabled={dup}>
                        {t.testCode} · {t.testName} (rev #{t.clinicalRevision}){dup ? ' — already added' : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
              <button type="button" className={BUTTON_SECONDARY} disabled={!selectedTestRev} onClick={addMember}>
                Add test
              </button>
            </div>

            {overlapWarnings.length > 0 && (
              <p role="alert" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs text-[#92400E]">
                ! Structural overlap warning:{' '}
                {overlapWarnings.map(w => `${w.testCode} also in ${w.sharedWith.join(', ')}`).join('; ')}.
              </p>
            )}

            {members.length === 0 ? (
              <p className="text-xs text-muted-foreground">No tests added yet.</p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">Code</th>
                    <th className="py-1 pr-2">Test</th>
                    <th className="py-1 pr-2">Dept</th>
                    <th className="py-1 pr-2">Rev</th>
                    <th className="py-1">Order</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m, idx) => (
                    <tr key={m.definitionRevision} className="border-b border-border last:border-b-0">
                      <td className="py-1 pr-2 tabular-nums">{idx + 1}</td>
                      <td className="py-1 pr-2 font-mono font-semibold">{m.testCode}</td>
                      <td className="py-1 pr-2">{m.testName}</td>
                      <td className="py-1 pr-2 text-muted-foreground">{m.departmentName}</td>
                      <td className="py-1 pr-2 font-mono">#{m.clinicalRevision}</td>
                      <td className="py-1">
                        <div className="flex gap-1">
                          <button type="button" className={BUTTON_SECONDARY} disabled={idx === 0} onClick={() => moveMember(idx, -1)}>Up</button>
                          <button type="button" className={BUTTON_SECONDARY} disabled={idx === members.length - 1} onClick={() => moveMember(idx, 1)}>Down</button>
                          <button type="button" className={BUTTON_SECONDARY} onClick={() => setMembers(prev => prev.filter((_, i) => i !== idx))}>Remove</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <button type="button" className={BUTTON_PRIMARY} disabled={busy || !onSavePackage} onClick={() => void handleSave()}>
            {busy ? 'Saving draft…' : 'Save package revision'}
          </button>
        </div>
      )}

      {tab === 'preview' && (
        latestDetail ? (
          <article className="space-y-4 rounded border border-border bg-background p-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
              <div>
                <h3 className="text-lg font-semibold">{latestDetail.code} · {latestDetail.name}</h3>
                <p className="text-xs text-muted-foreground">
                  {latestDetail.kind} · Revision #{latestDetail.revision} · {latestDetail.reason}
                </p>
              </div>
              {canEdit && (
                <button type="button" className={BUTTON_SECONDARY} onClick={() => openEdit(latestDetail)}>
                  Edit as new revision
                </button>
              )}
            </div>

            {latestDetail.overlapWarnings.length > 0 && (
              <p role="alert" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs text-[#92400E]">
                ! Overlap flags: {latestDetail.overlapWarnings.map(w => `${w.testCode} (${w.issues.join(', ')})`).join('; ')}
              </p>
            )}

            <div>
              <h4 className="mb-2 text-sm font-semibold">Included tests ({latestDetail.components.length})</h4>
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="py-1 pr-3">Code</th>
                    <th className="py-1 pr-3">Test</th>
                    <th className="py-1 pr-3">Department</th>
                    <th className="py-1 pr-3">Clinical rev</th>
                    <th className="py-1 text-right">Params / Specimens</th>
                  </tr>
                </thead>
                <tbody>
                  {latestDetail.components.map(c => (
                    <tr key={c.definitionRevision} className="border-b border-border last:border-b-0">
                      <td className="py-1 pr-3 font-mono font-semibold">{c.testCode}</td>
                      <td className="py-1 pr-3">{c.testName}</td>
                      <td className="py-1 pr-3 text-xs text-muted-foreground">{c.departmentName}</td>
                      <td className="py-1 pr-3 font-mono text-xs">#{c.clinicalRevision}</td>
                      <td className="py-1 text-right text-xs tabular-nums">{c.parameterCount} / {c.specimenCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="mb-2 text-sm font-semibold">Proposed draft prices (not active)</h4>
              {latestDetail.proposedPrices.length === 0 ? (
                <p className="text-xs text-muted-foreground">No proposed draft prices linked yet.</p>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-1 pr-3">Schedule</th>
                      <th className="py-1 pr-3">Scope</th>
                      <th className="py-1 pr-3">Category</th>
                      <th className="py-1 text-right">Proposed amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latestDetail.proposedPrices.map(p => (
                      <tr key={p.priceRevisionId} className="border-b border-border last:border-b-0">
                        <td className="py-1 pr-3 font-mono">{p.listCode} · {p.listName}</td>
                        <td className="py-1 pr-3">{p.branchId ? 'Branch override' : 'Organization default'}</td>
                        <td className="py-1 pr-3">{p.categoryKind}</td>
                        <td className="py-1 text-right font-mono font-semibold tabular-nums">
                          {p.amount} {p.currency}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </article>
        ) : (
          <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
            Select a package or profile to preview its configuration.
          </p>
        )
      )}

      {tab === 'history' && (
        <div className="space-y-4">
          {activeHistory.length === 0 ? (
            <p role="status" className="rounded border border-border bg-background p-4 text-sm text-muted-foreground">
              No saved revisions for the selected package.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-background">
                  <th className="px-3 py-2">Revision</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2 text-right">Tests</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Created (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {activeHistory.map(h => (
                  <tr key={h.revisionId} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-mono font-semibold">#{h.revision}</td>
                    <td className="px-3 py-2">{h.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{h.components.length}</td>
                    <td className="px-3 py-2">{h.reason}</td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{h.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {revisionDiff && (
            <div className="rounded border border-border bg-background p-4">
              <h4 className="mb-2 text-sm font-semibold">
                Changes from revision #{previousDetail?.revision} to #{latestDetail?.revision}
              </h4>
              <ul className="space-y-1 text-xs">
                {revisionDiff.map(row => (
                  <li key={row.testId} className="font-mono">
                    {row.change}: {row.testCode} ({row.testName})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

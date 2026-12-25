'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DraftApiError, formatDraftError, isAccessLossError } from './api';
import {
  compareReferences,
  listReferences,
  referenceHistory,
  referenceImpact,
  saveReference,
  type ReferenceRevision,
} from './reference-api';

type RangeRow = {
  criteria: string;
  display: string;
  lower: string;
  includeLower: '' | 'true' | 'false';
  upper: string;
  includeUpper: '' | 'true' | 'false';
  purpose: '' | 'REFERENCE' | 'CRITICAL';
  sex: string;
  ageUnit: '' | 'DAYS' | 'MONTHS' | 'YEARS';
  minAge: string;
  maxAge: string;
  qualitativeValue: string;
  criticalReviewNote: string;
};

type EditorState = {
  id?: string;
  expectedRevision: number;
  code: string;
  name: string;
  description: string;
  parameterKind: 'NUMERIC' | 'QUALITATIVE' | 'DESCRIPTIVE';
  unitCode: string;
  unitLabel: string;
  optionsText: string;
  reason: string;
  ranges: RangeRow[];
};

const INPUT_CLASS = 'rounded border border-border bg-card px-2.5 py-1.5 text-sm text-foreground';
const BTN_CLASS = 'cursor-pointer rounded border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';
const BTN_PRIMARY = 'cursor-pointer rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-50';

const blankRange = (): RangeRow => ({
  criteria: '',
  display: '',
  lower: '',
  includeLower: '',
  upper: '',
  includeUpper: '',
  purpose: 'REFERENCE',
  sex: '',
  ageUnit: '',
  minAge: '',
  maxAge: '',
  qualitativeValue: '',
  criticalReviewNote: '',
});

function toEditor(item?: ReferenceRevision, duplicate = false, latest?: ReferenceRevision): EditorState {
  if (!item) {
    return {
      expectedRevision: 0,
      code: '',
      name: '',
      description: '',
      parameterKind: 'NUMERIC',
      unitCode: '',
      unitLabel: '',
      optionsText: '',
      reason: '',
      ranges: [blankRange()],
    };
  }
  const d = item.definition;
  return {
    id: duplicate ? undefined : item.referenceId,
    expectedRevision: duplicate ? 0 : (latest ?? item).revision,
    code: duplicate ? '' : item.code,
    name: d.name,
    description: d.description ?? '',
    parameterKind: d.parameterKind,
    unitCode: d.unit?.code ?? '',
    unitLabel: d.unit?.label ?? '',
    optionsText: d.options.join(', '),
    reason: '',
    ranges: d.ranges.map(r => ({
      criteria: r.criteria,
      display: r.display,
      lower: r.lower ?? '',
      includeLower: r.includeLower === null ? '' : r.includeLower ? 'true' : 'false',
      upper: r.upper ?? '',
      includeUpper: r.includeUpper === null ? '' : r.includeUpper ? 'true' : 'false',
      purpose: (r.purpose ?? '') as RangeRow['purpose'],
      sex: r.applicability?.sex ?? '',
      ageUnit: (r.applicability?.ageUnit ?? '') as RangeRow['ageUnit'],
      minAge: r.applicability?.minAge ?? '',
      maxAge: r.applicability?.maxAge ?? '',
      qualitativeValue: r.qualitativeValue ?? '',
      criticalReviewNote: r.criticalReviewNote ?? '',
    })),
  };
}

export function ReferenceRangeMaster({ revision, onClose }: { revision: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const queryKey = ['reference-range-master', revision];
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<EditorState>();
  const [dirty, setDirty] = useState(false);
  const [details, setDetails] = useState<{ item: ReferenceRevision; tab: 'history' | 'impact' | 'compare' }>();
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const retry = useRef<{ body: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);

  const list = useQuery({
    queryKey: [...queryKey, search, kind, page],
    retry: false,
    queryFn: ({ signal }) => listReferences(revision, search, kind, page, signal),
  });
  const history = useQuery({
    queryKey: [...queryKey, 'history', details?.item.referenceId],
    enabled: details?.tab === 'history' || details?.tab === 'compare',
    retry: false,
    queryFn: ({ signal }) => referenceHistory(revision, details!.item.referenceId, 0, signal),
  });
  const impact = useQuery({
    queryKey: [...queryKey, 'impact', details?.item.referenceId],
    enabled: details?.tab === 'impact',
    retry: false,
    queryFn: ({ signal }) => referenceImpact(revision, details!.item.referenceId, signal),
  });
  const comparison = useQuery({
    queryKey: [...queryKey, 'compare', details?.item.referenceId, compareFrom, compareTo],
    enabled: details?.tab === 'compare' && compareFrom >= 1 && compareTo >= 1,
    retry: false,
    queryFn: ({ signal }) => compareReferences(revision, details!.item.referenceId, compareFrom, compareTo, signal),
  });

  const save = useMutation({
    mutationFn: ({ body, key }: { body: string; key: string }) => saveReference(revision, editor?.id, body, key),
    onSuccess: async saved => {
      retry.current = undefined;
      setEditor(undefined);
      setDirty(false);
      setNotice(`Saved reference configuration ${saved.code} revision #${saved.revision}.`);
      setError('');
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: failure => {
      if (failure instanceof DraftApiError && failure.status === 409) {
        setError('Code already exists or a newer revision was saved concurrently. Reload before saving.');
      } else if (failure instanceof DraftApiError && failure.code === 'REFERENCE_INTERVAL_OVERLAP') {
        setError('Numeric reference intervals overlap within identical demographic and age criteria.');
      } else {
        setError(formatDraftError(failure));
      }
    },
    onSettled: () => { submitting.current = false; },
  });

  function allowDiscard() {
    return !submitting.current && (!editor || !dirty || confirm('Discard unsaved reference range changes?'));
  }

  function updateEditor(patch: Partial<EditorState>) {
    setDirty(true);
    setEditor(prev => (prev ? { ...prev, ...patch } : prev));
  }

  function updateRange(index: number, patch: Partial<RangeRow>) {
    setDirty(true);
    setEditor(prev => prev ? {
      ...prev,
      ranges: prev.ranges.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    } : prev);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editor || submitting.current) return;
    const code = editor.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,24}$/.test(code)) {
      setError('Code must be 1–24 letters, numbers, hyphens, or underscores.');
      return;
    }
    if (!editor.name.trim() || !editor.reason.trim()) {
      setError('Name and revision reason are required.');
      return;
    }
    if (editor.parameterKind === 'NUMERIC' && (!editor.unitCode.trim() || !editor.unitLabel.trim())) {
      setError('Numeric reference configurations require both unit code and unit label.');
      return;
    }
    const options = editor.parameterKind === 'QUALITATIVE'
      ? editor.optionsText.split(',').map(s => s.trim()).filter(Boolean)
      : [];
    const ranges = editor.ranges.map(r => {
      const lower = editor.parameterKind === 'NUMERIC' && r.lower.trim() ? r.lower.trim() : null;
      const upper = editor.parameterKind === 'NUMERIC' && r.upper.trim() ? r.upper.trim() : null;
      const hasApp = Boolean(r.sex.trim() || r.ageUnit || r.minAge.trim() || r.maxAge.trim());
      return {
        criteria: r.criteria.trim(),
        display: r.display.trim(),
        lower,
        includeLower: lower !== null ? (r.includeLower === 'true') : null,
        upper,
        includeUpper: upper !== null ? (r.includeUpper === 'true') : null,
        purpose: r.purpose || null,
        applicability: hasApp ? {
          sex: r.sex.trim() || null,
          ageUnit: r.ageUnit || null,
          minAge: r.minAge.trim() || null,
          maxAge: r.maxAge.trim() || null,
        } : null,
        criticalReviewNote: r.criticalReviewNote.trim() || null,
        qualitativeValue: editor.parameterKind === 'QUALITATIVE' && r.qualitativeValue.trim()
          ? r.qualitativeValue.trim() : null,
      };
    });
    if (ranges.length === 0 || ranges.some(r => !r.criteria || !r.display)) {
      setError('Each reference row requires criteria text and display text.');
      return;
    }
    const body = JSON.stringify({
      code,
      expectedRevision: editor.expectedRevision,
      reason: editor.reason.trim(),
      definition: {
        name: editor.name.trim(),
        description: editor.description.trim() || null,
        parameterKind: editor.parameterKind,
        unit: editor.parameterKind === 'NUMERIC'
          ? { code: editor.unitCode.trim(), label: editor.unitLabel.trim() } : null,
        options,
        ranges,
      },
    });
    if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
    setError('');
    submitting.current = true;
    save.mutate(retry.current);
  }

  const queryError = list.error ?? history.error ?? impact.error ?? comparison.error;
  if (isAccessLossError(queryError) || isAccessLossError(save.error)) {
    return (
      <section className="space-y-3">
        <p role="alert">Reference Range Master access is unavailable. Refresh your session.</p>
        <button className={BTN_CLASS} onClick={onClose}>Back to Masters</button>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Reference Range Master (draft)</h2>
          <p className="text-xs text-muted-foreground">
            Organization-owned reusable draft ranges. Clinical approval, publication, and automatic flagging remain disabled.
          </p>
        </div>
        <button className={BTN_CLASS} disabled={save.isPending} onClick={() => { if (allowDiscard()) onClose(); }}>
          Back to Masters
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold">
          Search references
          <input type="search" className={INPUT_CLASS} maxLength={160} value={search}
            onChange={e => { setSearch(e.target.value); setPage(0); }} />
        </label>
        <label className="grid gap-1 text-xs font-semibold">
          Result type
          <select className={INPUT_CLASS} value={kind} onChange={e => { setKind(e.target.value); setPage(0); }}>
            <option value="">All types</option>
            <option value="NUMERIC">Numeric</option>
            <option value="QUALITATIVE">Qualitative</option>
            <option value="DESCRIPTIVE">Descriptive</option>
          </select>
        </label>
        <button className={BTN_PRIMARY} disabled={save.isPending} onClick={() => {
          if (!allowDiscard()) return;
          retry.current = undefined;
          setEditor(toEditor());
          setDirty(false);
          setError('');
          setNotice('');
        }}>
          New reference configuration
        </button>
      </div>

      {notice && <p role="status" className="rounded border border-success/40 bg-emerald-50 p-2 text-sm text-success">{notice}</p>}
      {queryError && <p role="alert" className="rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">{formatDraftError(queryError)}</p>}
      {list.isPending && <p role="status">Loading reference configurations…</p>}
      {list.data?.length === 0 && <p className="text-sm text-muted-foreground">No matching reference configurations.</p>}

      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs uppercase text-muted-foreground">
            <th className="py-2">Code</th><th>Name</th><th>Type</th><th>Unit</th><th>Rows</th><th>Revision</th><th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {list.data?.map(item => (
            <tr key={item.id} className="border-b border-border/60">
              <td className="py-2 font-mono">{item.code}</td>
              <td>{item.definition.name}</td>
              <td>{item.definition.parameterKind}</td>
              <td>{item.definition.unit?.code ?? '—'}</td>
              <td>{item.definition.ranges.length}</td>
              <td>#{item.revision}</td>
              <td className="flex flex-wrap gap-2 py-2">
                <button className={BTN_CLASS} disabled={save.isPending} onClick={() => {
                  if (!allowDiscard()) return;
                  retry.current = undefined;
                  setEditor(toEditor(item));
                  setDirty(false);
                  setError('');
                }}>Edit</button>
                <button className={BTN_CLASS} disabled={save.isPending} onClick={() => {
                  if (!allowDiscard()) return;
                  retry.current = undefined;
                  setEditor(toEditor(item, true));
                  setDirty(true);
                  setError('');
                }}>Duplicate</button>
                <button className={BTN_CLASS} onClick={() => setDetails({ item, tab: 'history' })}>History</button>
                <button className={BTN_CLASS} onClick={() => setDetails({ item, tab: 'impact' })}>Impact preview</button>
                <button className={BTN_CLASS} disabled={item.revision < 2} onClick={() => {
                  setCompareFrom(Math.max(1, item.revision - 1));
                  setCompareTo(item.revision);
                  setDetails({ item, tab: 'compare' });
                }}>Compare</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex gap-2">
        <button className={BTN_CLASS} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous references</button>
        <button className={BTN_CLASS} disabled={list.data?.length !== 25} onClick={() => setPage(page + 1)}>Next references</button>
      </div>

      {editor && (
        <form onSubmit={submit} className="space-y-4 rounded-md border border-border bg-card p-4">
          <h3 className="text-base font-semibold">
            {editor.id ? `Revise ${editor.code} (base #${editor.expectedRevision})` : 'Create reference configuration'}
          </h3>
          {error && <p role="alert" className="rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">{error}</p>}
          <fieldset disabled={save.isPending} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <label className="grid gap-1 text-xs font-semibold">
                Reference code
                <input className={`${INPUT_CLASS} font-mono uppercase`} readOnly={!!editor.id} value={editor.code}
                  onChange={e => updateEditor({ code: e.target.value })} maxLength={24} required />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Name
                <input className={INPUT_CLASS} value={editor.name}
                  onChange={e => updateEditor({ name: e.target.value })} maxLength={160} required />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Compatible parameter kind
                <select className={INPUT_CLASS} value={editor.parameterKind}
                  onChange={e => updateEditor({ parameterKind: e.target.value as EditorState['parameterKind'] })}>
                  <option value="NUMERIC">Numeric</option>
                  <option value="QUALITATIVE">Qualitative</option>
                  <option value="DESCRIPTIVE">Descriptive</option>
                </select>
              </label>
            </div>
            <label className="grid gap-1 text-xs font-semibold">
              Description (optional)
              <input className={INPUT_CLASS} value={editor.description}
                onChange={e => updateEditor({ description: e.target.value })} maxLength={500} />
            </label>
            {editor.parameterKind === 'NUMERIC' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-semibold">
                  Unit code
                  <input className={INPUT_CLASS} value={editor.unitCode}
                    onChange={e => updateEditor({ unitCode: e.target.value })} maxLength={32} required />
                </label>
                <label className="grid gap-1 text-xs font-semibold">
                  Unit label
                  <input className={INPUT_CLASS} value={editor.unitLabel}
                    onChange={e => updateEditor({ unitLabel: e.target.value })} maxLength={64} required />
                </label>
              </div>
            )}
            {editor.parameterKind === 'QUALITATIVE' && (
              <label className="grid gap-1 text-xs font-semibold">
                Allowed qualitative options (comma-separated)
                <input className={INPUT_CLASS} value={editor.optionsText}
                  onChange={e => updateEditor({ optionsText: e.target.value })} placeholder="e.g. Option A, Option B" />
              </label>
            )}

            <div className="space-y-3 rounded border border-border bg-background p-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">Structured criteria rows ({editor.ranges.length})</h4>
                <button type="button" className={BTN_CLASS} onClick={() => updateEditor({ ranges: [...editor.ranges, blankRange()] })}>
                  Add criteria row
                </button>
              </div>
              {editor.ranges.map((r, idx) => (
                <div key={idx} className="space-y-2 rounded border border-border bg-card p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Row #{idx + 1}</span>
                    {editor.ranges.length > 1 && (
                      <button type="button" className={BTN_CLASS}
                        onClick={() => updateEditor({ ranges: editor.ranges.filter((_, i) => i !== idx) })}>
                        Remove row
                      </button>
                    )}
                  </div>
                  <div className="grid gap-2 md:grid-cols-3">
                    <label className="grid gap-1 text-xs">
                      Purpose
                      <select className={INPUT_CLASS} value={r.purpose}
                        onChange={e => updateRange(idx, { purpose: e.target.value as RangeRow['purpose'] })}>
                        <option value="REFERENCE">Reference</option>
                        <option value="CRITICAL">Critical review note</option>
                        <option value="">Unspecified</option>
                      </select>
                    </label>
                    <label className="grid gap-1 text-xs">
                      Criteria label
                      <input className={INPUT_CLASS} required value={r.criteria}
                        onChange={e => updateRange(idx, { criteria: e.target.value })} />
                    </label>
                    <label className="grid gap-1 text-xs">
                      Display text
                      <input className={INPUT_CLASS} required value={r.display}
                        onChange={e => updateRange(idx, { display: e.target.value })} />
                    </label>
                    <label className="grid gap-1 text-xs">
                      Sex criterion (optional)
                      <input className={INPUT_CLASS} value={r.sex}
                        onChange={e => updateRange(idx, { sex: e.target.value })} />
                    </label>
                    <label className="grid gap-1 text-xs">
                      Age unit
                      <select className={INPUT_CLASS} value={r.ageUnit}
                        onChange={e => updateRange(idx, { ageUnit: e.target.value as RangeRow['ageUnit'] })}>
                        <option value="">None</option>
                        <option value="DAYS">Days</option>
                        <option value="MONTHS">Months</option>
                        <option value="YEARS">Years</option>
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1 text-xs">
                        Min age
                        <input className={INPUT_CLASS} inputMode="numeric" value={r.minAge}
                          onChange={e => updateRange(idx, { minAge: e.target.value })} />
                      </label>
                      <label className="grid gap-1 text-xs">
                        Max age
                        <input className={INPUT_CLASS} inputMode="numeric" value={r.maxAge}
                          onChange={e => updateRange(idx, { maxAge: e.target.value })} />
                      </label>
                    </div>
                  </div>
                  {editor.parameterKind === 'NUMERIC' && (
                    <div className="grid gap-2 sm:grid-cols-4">
                      <label className="grid gap-1 text-xs">
                        Lower bound
                        <input className={`${INPUT_CLASS} font-mono`} inputMode="decimal" value={r.lower}
                          onChange={e => updateRange(idx, { lower: e.target.value })} />
                      </label>
                      <label className="grid gap-1 text-xs">
                        Lower boundary
                        <select className={INPUT_CLASS} value={r.includeLower}
                          onChange={e => updateRange(idx, { includeLower: e.target.value as RangeRow['includeLower'] })}>
                          <option value="">Unspecified</option>
                          <option value="true">Inclusive (≥)</option>
                          <option value="false">Exclusive (&gt;)</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs">
                        Upper bound
                        <input className={`${INPUT_CLASS} font-mono`} inputMode="decimal" value={r.upper}
                          onChange={e => updateRange(idx, { upper: e.target.value })} />
                      </label>
                      <label className="grid gap-1 text-xs">
                        Upper boundary
                        <select className={INPUT_CLASS} value={r.includeUpper}
                          onChange={e => updateRange(idx, { includeUpper: e.target.value as RangeRow['includeUpper'] })}>
                          <option value="">Unspecified</option>
                          <option value="true">Inclusive (≤)</option>
                          <option value="false">Exclusive (&lt;)</option>
                        </select>
                      </label>
                    </div>
                  )}
                  {editor.parameterKind === 'QUALITATIVE' && (
                    <label className="grid gap-1 text-xs">
                      Reference qualitative value
                      <input className={INPUT_CLASS} value={r.qualitativeValue}
                        onChange={e => updateRange(idx, { qualitativeValue: e.target.value })} />
                    </label>
                  )}
                  <label className="grid gap-1 text-xs">
                    Review note (optional)
                    <input className={INPUT_CLASS} value={r.criticalReviewNote}
                      onChange={e => updateRange(idx, { criticalReviewNote: e.target.value })} />
                  </label>
                </div>
              ))}
            </div>

            <label className="grid gap-1 text-xs font-semibold">
              Revision reason
              <input className={INPUT_CLASS} required maxLength={500} value={editor.reason}
                onChange={e => updateEditor({ reason: e.target.value })} />
            </label>
            <div className="flex gap-2">
              <button type="submit" className={BTN_PRIMARY} disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save reference draft'}
              </button>
              <button type="button" className={BTN_CLASS} onClick={() => { if (allowDiscard()) { setEditor(undefined); setDirty(false); } }}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {details && (
        <section className="space-y-3 rounded-md border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">
              {details.item.code} — {details.tab === 'history' ? 'Revision history' : details.tab === 'impact' ? 'Change impact preview' : 'Revision comparison'}
            </h3>
            <button className={BTN_CLASS} onClick={() => setDetails(undefined)}>Close</button>
          </div>
          {details.tab === 'history' && (
            <ul className="space-y-2 text-sm">
              {history.data?.map(h => (
                <li key={h.id} className="rounded border border-border bg-background p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">Revision #{h.revision} · {h.definition.name}</span>
                    <button className={BTN_CLASS} onClick={() => {
                      if (!allowDiscard()) return;
                      setEditor(toEditor(h, false, details.item));
                      setDirty(true);
                    }}>Copy into new revision</button>
                  </div>
                  <p className="text-xs text-muted-foreground">{h.reason}</p>
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {h.definition.ranges.map((r, i) => (
                      <li key={i}>{r.purpose ?? 'DRAFT'}: {r.criteria} → {r.display}
                        {(r.lower !== null || r.upper !== null) && ` [${r.lower ?? ''}..${r.upper ?? ''}]`}
                        {r.qualitativeValue && ` (${r.qualitativeValue})`}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {details.tab === 'impact' && impact.data && (
            <div className="space-y-3 text-sm">
              <p className="text-xs text-muted-foreground">
                Latest revision is #{impact.data.latestRevision}. Existing pinned parameters, tests, and profiles never update automatically.
              </p>
              <div>
                <h4 className="font-semibold">Affected parameters ({impact.data.parameters.length})</h4>
                {impact.data.parameters.length === 0 ? <p className="text-xs text-muted-foreground">None pinned.</p> : (
                  <ul className="list-disc pl-5 text-xs">
                    {impact.data.parameters.map(p => (
                      <li key={`${p.parameterRevisionId}:${p.pinnedReferenceRevision}`}>
                        {p.code} ({p.label}) rev #{p.parameterRevision} · pinned ref #{p.pinnedReferenceRevision}
                        {p.needsAdoption ? ` — newer ref #${p.latestReferenceRevision} requires explicit adoption` : ' (current)'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4 className="font-semibold">Affected tests ({impact.data.tests.length})</h4>
                {impact.data.tests.length === 0 ? <p className="text-xs text-muted-foreground">None pinned.</p> : (
                  <ul className="list-disc pl-5 text-xs">
                    {impact.data.tests.map(t => (
                      <li key={`${t.testRevisionId}:${t.pinnedReferenceRevision}`}>
                        {t.code} ({t.name}) rev #{t.testRevision} · pinned ref #{t.pinnedReferenceRevision}
                        {t.needsAdoption ? ` — newer ref #${t.latestReferenceRevision} requires explicit adoption` : ' (current)'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4 className="font-semibold">Affected profiles ({impact.data.profiles.length})</h4>
                {impact.data.profiles.length === 0 ? <p className="text-xs text-muted-foreground">None pinned (or profile view requires package.read).</p> : (
                  <ul className="list-disc pl-5 text-xs">
                    {impact.data.profiles.map(pr => (
                      <li key={`${pr.groupId}:${pr.profileRevision}:${pr.viaKind}:${pr.viaCode}`}>
                        {pr.code} ({pr.name}) rev #{pr.profileRevision} via {pr.viaKind} {pr.viaCode}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
          {details.tab === 'compare' && (
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap gap-3">
                <label className="text-xs">From revision{' '}
                  <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareFrom}
                    onChange={e => setCompareFrom(Number(e.target.value) || 1)} />
                </label>
                <label className="text-xs">To revision{' '}
                  <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareTo}
                    onChange={e => setCompareTo(Number(e.target.value) || 1)} />
                </label>
              </div>
              {comparison.data && (
                comparison.data.changes.length === 0 ? <p className="text-xs">No differences between selected revisions.</p> : (
                  <ul className="space-y-1 text-xs">
                    {comparison.data.changes.map((c, idx) => (
                      <li key={idx} className="rounded border border-border bg-background p-2">
                        <strong>{c.field}</strong> ({c.change}): {c.previousValue ?? '—'} → {c.nextValue ?? '—'}
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          )}
        </section>
      )}
    </section>
  );
}

'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CommercialApiError } from '@/features/price-draft-preview/api';
import {
  createPackageDraft,
  fetchPackageAvailableParameters,
  fetchPackageAvailableTests,
  fetchPackageHistory,
  fetchPackagesByKind,
  fetchProfileDiff,
  formatPackageError,
  revisePackageDraft,
  type PackageRevisionDetailDto,
} from './api';

type MemberItem = { kind: 'TEST' | 'PARAMETER'; revisionId: string; code: string; label: string; rev: number; section: string };

const INPUT_CLASS = 'rounded border border-border bg-card px-2.5 py-1.5 text-sm text-foreground';
const BTN_CLASS = 'cursor-pointer rounded border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';
const BTN_PRIMARY = 'cursor-pointer rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-50';

export function ClinicalProfileMaster({
  revision,
  canManageOrg,
  onAccessLoss,
}: {
  revision: string;
  canManageOrg: boolean;
  onAccessLoss?: () => void;
}) {
  const client = useQueryClient();
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ groupId?: string; expectedRevision: number }>();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [heading, setHeading] = useState('');
  const [reportingTitle, setReportingTitle] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [reason, setReason] = useState('');
  const [sectionDraft, setSectionDraft] = useState('General');
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const retry = useRef<{ fp: string; key: string } | null>(null);

  const testsQ = useQuery({
    queryKey: ['profile-master', revision, 'tests'],
    queryFn: ({ signal }) => fetchPackageAvailableTests(revision, signal),
    gcTime: 0,
  });
  const paramsQ = useQuery({
    queryKey: ['profile-master', revision, 'params'],
    queryFn: ({ signal }) => fetchPackageAvailableParameters(revision, signal),
    gcTime: 0,
  });
  const listQ = useQuery({
    queryKey: ['profile-master', revision, 'list'],
    queryFn: ({ signal }) => fetchPackagesByKind(revision, 'PROFILE', signal),
    gcTime: 0,
  });
  const activeGroupId = selectedGroupId ?? listQ.data?.[0]?.groupId ?? null;
  const historyQ = useQuery({
    queryKey: ['profile-master', revision, 'history', activeGroupId],
    enabled: activeGroupId != null,
    queryFn: ({ signal }) => fetchPackageHistory(revision, activeGroupId!, signal),
    gcTime: 0,
  });
  const diffQ = useQuery({
    queryKey: ['profile-master', revision, 'diff', activeGroupId, compareFrom, compareTo],
    enabled: compareOpen && activeGroupId != null && compareFrom >= 1 && compareTo >= 1,
    queryFn: ({ signal }) => fetchProfileDiff(revision, activeGroupId!, compareFrom, compareTo, signal),
    gcTime: 0,
  });

  const anyErr = testsQ.error ?? paramsQ.error ?? listQ.error ?? historyQ.error;
  if (anyErr instanceof CommercialApiError && [401, 423].includes(anyErr.status)) {
    onAccessLoss?.();
  }

  function loadRevisionIntoEditor(detail: PackageRevisionDetailDto, adoptLatest = false) {
    const sectionByKey = new Map<string, string>();
    for (const sec of detail.presentation?.sections ?? []) {
      for (const e of sec.entries) sectionByKey.set(`${e.kind}:${e.revisionId}`, sec.title);
    }
    const nextMembers: MemberItem[] = [];
    for (const c of detail.components) {
      const targetRevId = adoptLatest && c.latestDefinitionRevision ? c.latestDefinitionRevision : c.definitionRevision;
      const targetRevNum = adoptLatest && c.latestClinicalRevision ? c.latestClinicalRevision : c.clinicalRevision;
      nextMembers.push({
        kind: 'TEST',
        revisionId: targetRevId,
        code: c.testCode,
        label: c.testName,
        rev: targetRevNum,
        section: sectionByKey.get(`TEST:${c.definitionRevision}`) ?? 'General',
      });
    }
    for (const p of detail.independentParameters ?? []) {
      const targetRevId = adoptLatest ? p.latestParameterRevision : p.parameterRevision;
      const targetRevNum = adoptLatest ? p.latestRevision : p.revision;
      nextMembers.push({
        kind: 'PARAMETER',
        revisionId: targetRevId,
        code: p.code,
        label: p.label,
        rev: targetRevNum,
        section: sectionByKey.get(`PARAMETER:${p.parameterRevision}`) ?? 'General',
      });
    }
    setEditing({ groupId: detail.groupId, expectedRevision: historyQ.data?.total ?? detail.revision });
    setCode(detail.code);
    setName(detail.name);
    setDescription(detail.description ?? '');
    setHeading(detail.presentation?.heading ?? '');
    setReportingTitle(detail.presentation?.reportingTitle ?? '');
    setReportNote(detail.presentation?.reportNote ?? '');
    setMembers(nextMembers);
    setReason('');
    setNotice(adoptLatest ? 'Loaded latest test and parameter revisions into new profile draft. Review and save.' : '');
    setError('');
  }

  const save = useMutation({
    mutationFn: async () => {
      const testRevs = members.filter(m => m.kind === 'TEST').map(m => m.revisionId);
      const paramRevs = members.filter(m => m.kind === 'PARAMETER').map(m => m.revisionId);
      const sectionsMap = new Map<string, Array<{ kind: 'TEST' | 'PARAMETER'; revisionId: string }>>();
      for (const m of members) {
        const title = m.section.trim() || 'General';
        if (!sectionsMap.has(title)) sectionsMap.set(title, []);
        sectionsMap.get(title)!.push({ kind: m.kind, revisionId: m.revisionId });
      }
      const presentation = {
        heading: heading.trim() || null,
        reportingTitle: reportingTitle.trim() || null,
        reportNote: reportNote.trim() || null,
        sections: [...sectionsMap.entries()].map(([title, entries]) => ({ title, entries })),
      };
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim() || null,
        reason: reason.trim(),
        definitionRevisions: testRevs,
        parameterRevisions: paramRevs,
        presentation,
      };
      const fp = JSON.stringify(payload);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      if (!editing?.groupId) {
        return createPackageDraft(revision, retry.current.key, { kind: 'PROFILE', ...payload });
      }
      return revisePackageDraft(revision, retry.current.key, editing.groupId, {
        expectedRevision: editing.expectedRevision,
        name: payload.name,
        reason: payload.reason,
        definitionRevisions: payload.definitionRevisions,
        parameterRevisions: payload.parameterRevisions,
        presentation: payload.presentation,
      });
    },
    onSuccess: async saved => {
      retry.current = null;
      setEditing(undefined);
      setSelectedGroupId(saved.groupId);
      setNotice(`Saved clinical profile draft revision #${saved.revision}.`);
      setError('');
      await client.invalidateQueries({ queryKey: ['profile-master', revision] });
    },
    onError: err => {
      if (err instanceof CommercialApiError && err.status === 409) retry.current = null;
      setError(formatPackageError(err));
    },
  });

  function move(idx: number, delta: number) {
    const target = idx + delta;
    if (target < 0 || target >= members.length) return;
    const copy = [...members];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setMembers(copy);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3 text-xs">
        <span className="text-muted-foreground">
          Clinical profiles combine version-pinned tests and independent reusable parameters with report section headings. No recursive profile-in-profile composition is permitted.
        </span>
        {canManageOrg && (
          <button className={BTN_PRIMARY} onClick={() => {
            setEditing({ expectedRevision: 0 });
            setCode(''); setName(''); setDescription('');
            setHeading(''); setReportingTitle(''); setReportNote('');
            setReason(''); setMembers([]); setNotice(''); setError('');
          }}>New clinical profile</button>
        )}
      </div>

      {notice && <p role="status" className="rounded border border-success/40 bg-emerald-50 p-2 text-sm text-success">{notice}</p>}
      {(error || anyErr) && <p role="alert" className="rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">{error || formatPackageError(anyErr)}</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="space-y-2 rounded-md border border-border bg-card p-3">
          <h3 className="text-sm font-semibold">Clinical profiles ({listQ.data?.length ?? 0})</h3>
          {listQ.data?.length === 0 && <p className="text-xs text-muted-foreground">No clinical profiles created yet.</p>}
          <ul className="space-y-1 text-xs">
            {listQ.data?.map(p => (
              <li key={p.groupId}>
                <button
                  type="button"
                  onClick={() => { setSelectedGroupId(p.groupId); setCompareOpen(false); }}
                  className={`w-full cursor-pointer rounded border px-2.5 py-2 text-left ${activeGroupId === p.groupId ? 'border-primary bg-background font-semibold' : 'border-border'}`}
                >
                  <span className="font-mono">{p.code}</span> · {p.name} (rev #{p.latestRevision}, {p.componentCount} item(s))
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3 rounded-md border border-border bg-card p-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Revision history & preview</h3>
            {historyQ.data && historyQ.data.total >= 2 && (
              <button className={BTN_CLASS} onClick={() => {
                if (!compareOpen) {
                  setCompareFrom(Math.max(1, historyQ.data.total - 1));
                  setCompareTo(historyQ.data.total);
                }
                setCompareOpen(!compareOpen);
              }}>{compareOpen ? 'Hide diff' : 'Compare revisions'}</button>
            )}
          </div>
          {compareOpen && (
            <div className="space-y-2 rounded border border-border bg-background p-3 text-xs">
              <div className="flex gap-3">
                <label>From rev <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareFrom}
                  onChange={e => setCompareFrom(Number(e.target.value) || 1)} /></label>
                <label>To rev <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareTo}
                  onChange={e => setCompareTo(Number(e.target.value) || 1)} /></label>
              </div>
              {diffQ.data && (
                <>
                  <p>Presentation metadata changed: <strong>{diffQ.data.presentationChanged ? 'Yes' : 'No'}</strong></p>
                  <p className="font-semibold">Tests</p>
                  <ul className="list-disc pl-5">{diffQ.data.tests.map(t => (
                    <li key={t.testId}>{t.testCode} · {t.testName}: {t.change}</li>
                  ))}</ul>
                  <p className="font-semibold">Independent parameters</p>
                  <ul className="list-disc pl-5">{diffQ.data.parameters.map(p => (
                    <li key={p.parameterId}>{p.code} · {p.label}: {p.change}</li>
                  ))}</ul>
                </>
              )}
            </div>
          )}
          {historyQ.data?.items.map(r => {
            const hasOutdated = r.components.some(c => c.hasNewerRevision)
              || (r.independentParameters ?? []).some(p => p.hasNewerRevision);
            return (
              <article key={r.revisionId} className="space-y-2 rounded border border-border bg-background p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>{r.code} · {r.name}</strong> — Revision #{r.revision} · {r.reason}
                  </div>
                  {canManageOrg && (
                    <div className="flex gap-2">
                      <button className={BTN_CLASS} onClick={() => loadRevisionIntoEditor(r, false)}>Edit new revision</button>
                      {hasOutdated && (
                        <button className={BTN_CLASS} onClick={() => loadRevisionIntoEditor(r, true)}>
                          Adopt latest component revisions
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {r.presentation?.heading && <p>Heading: <strong>{r.presentation.heading}</strong></p>}
                {r.presentation?.reportingTitle && <p>Reporting title: {r.presentation.reportingTitle}</p>}
                {r.presentation?.reportNote && <p>Report note: {r.presentation.reportNote}</p>}
                <p className="font-semibold">Pinned tests ({r.components.length})</p>
                <ul className="list-disc pl-5">
                  {r.components.map(c => (
                    <li key={c.definitionRevision}>
                      {c.testCode} · {c.testName} (test rev #{c.clinicalRevision}
                      {c.hasNewerRevision ? ` — newer #${c.latestClinicalRevision} available` : ' — current'})
                    </li>
                  ))}
                </ul>
                {(r.independentParameters?.length ?? 0) > 0 && (
                  <>
                    <p className="font-semibold">Pinned independent parameters ({r.independentParameters!.length})</p>
                    <ul className="list-disc pl-5">
                      {r.independentParameters!.map(p => (
                        <li key={p.parameterRevision}>
                          {p.code} · {p.label} (param rev #{p.revision}
                          {p.hasNewerRevision ? ` — newer #${p.latestRevision} available` : ' — current'})
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </article>
            );
          })}
        </section>
      </div>

      {editing && (
        <form onSubmit={e => {
          e.preventDefault();
          if (!code.trim() || !name.trim() || !reason.trim() || members.length === 0) {
            setError('Code, name, reason, and at least one test or parameter are required.');
            return;
          }
          save.mutate();
        }} className="space-y-3 rounded-md border border-border bg-card p-4">
          <h3 className="text-base font-semibold">
            {editing.groupId ? `Revise profile ${code} (base #${editing.expectedRevision})` : 'Create clinical profile'}
          </h3>
          <fieldset disabled={save.isPending} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <label className="grid gap-1 text-xs font-semibold">
                Profile code
                <input className={`${INPUT_CLASS} font-mono uppercase`} readOnly={!!editing.groupId} required maxLength={24}
                  value={code} onChange={e => setCode(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Profile name
                <input className={INPUT_CLASS} required maxLength={160} value={name} onChange={e => setName(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Description (optional)
                <input className={INPUT_CLASS} maxLength={500} value={description} onChange={e => setDescription(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Section heading (optional)
                <input className={INPUT_CLASS} maxLength={160} value={heading} onChange={e => setHeading(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Reporting title (optional)
                <input className={INPUT_CLASS} maxLength={160} value={reportingTitle} onChange={e => setReportingTitle(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Report presentation note (optional)
                <input className={INPUT_CLASS} maxLength={500} value={reportNote} onChange={e => setReportNote(e.target.value)} />
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2 rounded border border-border bg-background p-3 text-xs">
              <div className="space-y-2">
                <label className="block font-semibold">Section for added items{' '}
                  <input className={INPUT_CLASS} value={sectionDraft} onChange={e => setSectionDraft(e.target.value)} maxLength={120} />
                </label>
                <p className="font-semibold">Add pinned test</p>
                <ul className="max-h-40 space-y-1 overflow-auto">
                  {testsQ.data?.map(t => (
                    <li key={t.definitionRevision}>
                      <button type="button" className={BTN_CLASS}
                        disabled={members.some(m => m.kind === 'TEST' && m.code === t.testCode)}
                        onClick={() => setMembers([...members, {
                          kind: 'TEST', revisionId: t.definitionRevision, code: t.testCode,
                          label: t.testName, rev: t.clinicalRevision, section: sectionDraft.trim() || 'General',
                        }])}>
                        + {t.testCode} · {t.testName} (#{t.clinicalRevision})
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <p className="font-semibold">Add independent reusable parameter</p>
                <ul className="max-h-40 space-y-1 overflow-auto">
                  {paramsQ.data?.map(p => (
                    <li key={p.parameterRevision}>
                      <button type="button" className={BTN_CLASS}
                        disabled={members.some(m => m.kind === 'PARAMETER' && m.code === p.code)}
                        onClick={() => setMembers([...members, {
                          kind: 'PARAMETER', revisionId: p.parameterRevision, code: p.code,
                          label: p.label, rev: p.revision, section: sectionDraft.trim() || 'General',
                        }])}>
                        + {p.code} · {p.label} (#{p.revision})
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <p className="font-semibold">Ordered profile members ({members.length})</p>
              {members.map((m, idx) => (
                <div key={`${m.kind}:${m.revisionId}`} className="flex flex-wrap items-center gap-2 rounded border border-border bg-background p-2">
                  <span className="font-mono font-semibold">{m.kind}</span>
                  <span>{m.code} · {m.label} (#{m.rev})</span>
                  <input className={`${INPUT_CLASS} ml-auto w-40`} aria-label={`Section for ${m.code}`} value={m.section}
                    onChange={e => setMembers(members.map((x, i) => i === idx ? { ...x, section: e.target.value } : x))} />
                  <button type="button" className={BTN_CLASS} disabled={idx === 0} onClick={() => move(idx, -1)}>Up</button>
                  <button type="button" className={BTN_CLASS} disabled={idx === members.length - 1} onClick={() => move(idx, 1)}>Down</button>
                  <button type="button" className={BTN_CLASS} onClick={() => setMembers(members.filter((_, i) => i !== idx))}>Remove</button>
                </div>
              ))}
            </div>

            <label className="grid gap-1 text-xs font-semibold">
              Revision reason
              <input className={INPUT_CLASS} required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
            </label>
            <div className="flex gap-2">
              <button type="submit" className={BTN_PRIMARY} disabled={save.isPending}>Save clinical profile draft</button>
              <button type="button" className={BTN_CLASS} onClick={() => setEditing(undefined)}>Cancel</button>
            </div>
          </fieldset>
        </form>
      )}
    </div>
  );
}

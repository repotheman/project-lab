'use client';

import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DraftApiError, formatDraftError, isAccessLossError } from './api';
import { compareParameters, listParameters, parameterHistory, parameterUsage, saveParameter, type ParameterRevision } from './parameter-api';
import { listReferences } from './reference-api';
import { ParameterEditor } from './parameter-editor';
import { blankDraftForm, draftParameterFormSchema, emptyParameter, parameterForm, parameterPayload,
  type ClinicalDraftFormValues } from './schema';

type Editor = { id?: string; revision: number };

export function ParameterMaster({ revision, onClose }: { revision: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const queryKey = ['parameter-master', revision];
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [details, setDetails] = useState<{ item: ParameterRevision; tab: 'history' | 'usage' | 'compare'; page: number }>();
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [selectedRefRevId, setSelectedRefRevId] = useState<string>('');
  const [editor, setEditor] = useState<Editor>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const form = useForm<ClinicalDraftFormValues>();
  const retry = useRef<{ body: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);
  const list = useQuery({ queryKey: [...queryKey, query, kind, page], retry: false,
    queryFn: ({ signal }) => listParameters(revision, query, kind, page, signal) });
  const refsList = useQuery({ queryKey: ['reference-range-master', revision, 'picker'], retry: false, enabled: !!editor,
    queryFn: ({ signal }) => listReferences(revision, '', '', 0, signal) });
  const history = useQuery({ queryKey: [...queryKey, 'history', details?.item.parameterId, details?.page],
    enabled: details?.tab === 'history', retry: false,
    queryFn: ({ signal }) => parameterHistory(revision, details!.item.parameterId, details!.page, signal) });
  const usage = useQuery({ queryKey: [...queryKey, 'usage', details?.item.parameterId, details?.page],
    enabled: details?.tab === 'usage', retry: false,
    queryFn: ({ signal }) => parameterUsage(revision, details!.item.parameterId, details!.page, signal) });
  const comparison = useQuery({ queryKey: [...queryKey, 'compare', details?.item.parameterId, compareFrom, compareTo],
    enabled: details?.tab === 'compare' && compareFrom >= 1 && compareTo >= 1, retry: false,
    queryFn: ({ signal }) => compareParameters(revision, details!.item.parameterId, compareFrom, compareTo, signal) });

  const save = useMutation({
    mutationFn: ({ body, key }: { body: string; key: string }) => saveParameter(revision, editor?.id, body, key),
    onSuccess: async saved => {
      retry.current = undefined;
      form.reset();
      setEditor(undefined);
      setNotice(`Saved ${saved.definition.code} revision #${saved.revision}.`);
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: failure => {
      if (failure instanceof DraftApiError && failure.status === 409) {
        setError('The code is already in use or a newer revision exists. Review the latest revision and try again.');
      } else if (failure instanceof DraftApiError && failure.code === 'REFERENCE_INTERVAL_OVERLAP') {
        setError('Reference intervals overlap within the same age and demographic criteria. Check the numeric bounds and boundary inclusion.');
      } else {
        setError(formatDraftError(failure));
      }
    },
    onSettled: () => { submitting.current = false; },
  });

  function allowDiscard() {
    return !submitting.current && (!editor || !form.formState.isDirty || confirm('Discard unsaved parameter changes?'));
  }
  function open(item?: ParameterRevision, duplicate = false, latest?: ParameterRevision, adoptRefId?: string) {
    if (!allowDiscard()) return;
    retry.current = undefined;
    const base = item ? parameterForm(item.definition) : emptyParameter();
    const refId = adoptRefId ?? item?.definition.referenceSourceRevision ?? '';
    setSelectedRefRevId(refId);
    form.reset({ ...blankDraftForm({ name: '', departmentId: '' }),
      parameters: [{ ...base, code: duplicate ? '' : base.code, referenceSourceRevision: refId || undefined }] });
    setEditor(item && !duplicate ? { id: item.parameterId, revision: (latest ?? item).revision } : { revision: 0 });
    setNotice(adoptRefId ? 'Loaded newer reusable reference revision into this draft. Review and save to adopt.' : '');
    setError('');
  }
  const queryError = list.error ?? history.error ?? usage.error ?? comparison.error;
  if (isAccessLossError(queryError) || isAccessLossError(save.error)) return <section>
    <p role="alert">Parameter draft access is unavailable. Refresh your session.</p>
    <button onClick={onClose}>Back to Masters</button>
  </section>;

  return <section className="space-y-4">
    <button disabled={save.isPending} onClick={() => { if (allowDiscard()) onClose(); }}>Back to Masters</button>
    <h2>Parameter Master</h2>
    <p>Organization drafts. Tests use the exact revision selected when they are saved.</p>
    <div className="flex flex-wrap gap-4">
      <label>Search parameters <input type="search" maxLength={160} value={query}
        onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
      <label>Filter result type <select value={kind} onChange={event => { setKind(event.target.value); setPage(0); }}>
        <option value="">All types</option><option value="NUMERIC">Numeric</option>
        <option value="QUALITATIVE">Qualitative</option><option value="DESCRIPTIVE">Text</option>
      </select></label>
      <button disabled={save.isPending} onClick={() => open()}>New parameter</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {queryError && <p role="alert">{formatDraftError(queryError)}</p>}
    {list.isPending && <p>Loading parameters…</p>}
    {list.data?.length === 0 && <p>No matching parameters.</p>}
    <table className="w-full text-left">
      <thead><tr><th>Code</th><th>Name</th><th>Result type</th><th>Reference pin</th><th>Revision</th><th>Actions</th></tr></thead>
      <tbody>{list.data?.map(item => <tr key={item.id}>
        <td>{item.definition.code}</td><td>{item.definition.label}</td><td>{item.definition.kind}</td>
        <td>{item.referencePin ? `${item.referencePin.code} #${item.referencePin.pinnedRevision}${item.referencePin.hasNewerRevision ? ` (latest #${item.referencePin.latestRevision})` : ''}` : 'Inline'}</td>
        <td>{item.revision}</td>
        <td className="flex flex-wrap gap-3">
          <button disabled={save.isPending} onClick={() => open(item)}>Edit</button>
          {item.referencePin?.hasNewerRevision && <button disabled={save.isPending}
            onClick={() => open(item, false, item, item.referencePin!.latestRevisionId)}>
            Adopt ref #{item.referencePin.latestRevision}
          </button>}
          <button disabled={save.isPending} onClick={() => open(item, true)}>Duplicate</button>
          <button onClick={() => setDetails({ item, tab: 'history', page: 0 })}>History</button>
          <button onClick={() => setDetails({ item, tab: 'usage', page: 0 })}>Usage</button>
          <button disabled={item.revision < 2} onClick={() => {
            setCompareFrom(Math.max(1, item.revision - 1));
            setCompareTo(item.revision);
            setDetails({ item, tab: 'compare', page: 0 });
          }}>Compare</button>
        </td>
      </tr>)}</tbody>
    </table>
    <button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous parameters</button>{' '}
    <button disabled={list.data?.length !== 25} onClick={() => setPage(page + 1)}>Next parameters</button>

    {editor && <form className="space-y-3" onSubmit={form.handleSubmit(values => {
      if (submitting.current) return;
      const parsed = draftParameterFormSchema.safeParse(values.parameters[0]);
      if (!parsed.success || !values.reason?.trim()) {
        setError('Enter a revision reason and check the parameter fields, including numeric display precision.');
        return;
      }
      const payload = parameterPayload({ ...parsed.data, referenceSourceRevision: selectedRefRevId || undefined });
      const body = JSON.stringify({ expectedRevision: editor.revision, reason: values.reason.trim(),
        definition: payload });
      if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
      setError('');
      submitting.current = true;
      save.mutate(retry.current);
    })}>
      <h3>{editor.id ? 'Edit parameter draft' : 'Create parameter draft'}</h3>
      {error && <p role="alert">{error}</p>}
      <label className="block text-sm">Reusable Reference Range (optional){' '}
        <select value={selectedRefRevId} onChange={e => {
          const nextId = e.target.value;
          setSelectedRefRevId(nextId);
          form.setValue('parameters.0.referenceSourceRevision', nextId || undefined, { shouldDirty: true });
          const picked = refsList.data?.find(r => r.id === nextId);
          if (picked) {
            form.setValue('parameters.0.kind', picked.definition.parameterKind, { shouldDirty: true });
            if (picked.definition.unit) {
              form.setValue('parameters.0.unitEnabled', true, { shouldDirty: true });
              form.setValue('parameters.0.unitCode', picked.definition.unit.code, { shouldDirty: true });
              form.setValue('parameters.0.unitLabel', picked.definition.unit.label, { shouldDirty: true });
            }
            if (picked.definition.options.length > 0) {
              form.setValue('parameters.0.options', picked.definition.options.map(value => ({ value })), { shouldDirty: true });
            }
          }
        }}>
          <option value="">Inline ranges (none pinned)</option>
          {refsList.data?.map(ref => (
            <option key={ref.id} value={ref.id}>
              {ref.code} · {ref.definition.name} ({ref.definition.parameterKind}{ref.definition.unit ? ` / ${ref.definition.unit.code}` : ''}) rev #{ref.revision}
            </option>
          ))}
        </select>
      </label>
      <ParameterEditor index={0} total={1} reusableMaster fixedCode={!!editor.id} control={form.control}
        register={form.register} setValue={form.setValue} errors={form.formState.errors} disabled={save.isPending}
        onMoveUp={() => {}} onMoveDown={() => {}} onRemove={() => {}} />
      <label>Revision reason <input required maxLength={500} {...form.register('reason')} /></label>{' '}
      <button disabled={save.isPending}>Save parameter draft</button>{' '}
      <button type="button" onClick={() => { if (allowDiscard()) setEditor(undefined); }}>Cancel</button>
    </form>}

    {details && <section className="space-y-2">
      <h3>{details.item.definition.code} {details.tab === 'history' ? 'revision history' : details.tab === 'usage' ? 'usage' : 'revision comparison'}</h3>
      {details.tab === 'compare' ? <div className="space-y-2 text-sm">
        <div className="flex flex-wrap gap-3">
          <label>From revision <input type="number" min={1} value={compareFrom} onChange={e => setCompareFrom(Number(e.target.value) || 1)} /></label>
          <label>To revision <input type="number" min={1} value={compareTo} onChange={e => setCompareTo(Number(e.target.value) || 1)} /></label>
        </div>
        {comparison.data?.changes.length === 0 ? <p>No differences between selected revisions.</p> : (
          <ul>{comparison.data?.changes.map((c, idx) => (
            <li key={idx}><strong>{c.field}</strong> ({c.change}): {c.previousValue ?? '—'} → {c.nextValue ?? '—'}</li>
          ))}</ul>
        )}
      </div> : details.tab === 'history' ? <ul>{history.data?.map(item => <li key={item.id}>
        Revision #{item.revision} · {item.definition.label}
        {item.referencePin && ` · Ref ${item.referencePin.code} #${item.referencePin.pinnedRevision}`} · {item.reason}{' '}
        <button disabled={save.isPending} onClick={() => open(item, false, details.item)}>Copy into new revision</button>
      </li>)}</ul> : <ul>{usage.data?.map(item => <li
        key={`${item.testId}:${item.testRevision}:${item.profileCode ?? ''}:${item.profileRevision ?? ''}`}>
        {item.testCode} · {item.testName} revision #{item.testRevision} uses parameter revision #{item.parameterRevision}
        {item.profileCode && ` · Profile ${item.profileCode} revision #${item.profileRevision}`}
      </li>)}</ul>}
      {details.tab !== 'compare' && (details.tab === 'history' ? history.data : usage.data)?.length === 0 && <p>No records on this page.</p>}
      {details.tab !== 'compare' && <>
        <button disabled={details.page === 0} onClick={() => setDetails({ ...details, page: details.page - 1 })}>Previous</button>{' '}
        <button disabled={(details.tab === 'history' ? history.data : usage.data)?.length !== 25}
          onClick={() => setDetails({ ...details, page: details.page + 1 })}>Next</button>{' '}
      </>}
      <button onClick={() => setDetails(undefined)}>Close details</button>
    </section>}
  </section>;
}

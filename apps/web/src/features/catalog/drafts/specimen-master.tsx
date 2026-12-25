'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { DraftApiError, formatDraftError, isAccessLossError } from './api';
import { compareSpecimens, listSpecimens, specimenHistory, specimenUsage, saveSpecimen, type SpecimenRevision } from './specimen-api';
import { listContainers } from './container-api';

const specimenForm = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{1,24}$/, 'Enter 1–24 letters, numbers, hyphens or underscores.'),
  material: z.string().trim().min(1, 'Enter the laboratory’s specimen type.').max(160),
  container: z.string().trim().max(160),
  containerSourceRevision: z.string().optional(),
  quantity: z.string().trim().max(32),
  quantityUnit: z.string().trim().max(64),
  instructions: z.string().trim().max(1000),
  handling: z.string().trim().max(1000),
  reason: z.string().trim().min(1, 'Enter a reason for this revision.').max(500),
}).refine(form => (!form.quantity && !form.quantityUnit) ||
  (!!form.quantityUnit && /^[0-9]+(?:\.[0-9]+)?$/.test(form.quantity) && /[1-9]/.test(form.quantity)),
{ path: ['quantity'], message: 'Enter a positive decimal quantity and its unit, or leave both blank.' });
type SpecimenForm = z.infer<typeof specimenForm>;
const empty: SpecimenForm = { code: '', material: '', container: '', containerSourceRevision: '', quantity: '', quantityUnit: '',
  instructions: '', handling: '', reason: '' };
const fields: Array<[keyof SpecimenForm, string]> = [
  ['code', 'Specimen code'], ['material', 'Specimen type'], ['container', 'Container type'],
  ['quantity', 'Collection quantity'], ['quantityUnit', 'Quantity unit'], ['instructions', 'Collection instructions'],
  ['handling', 'Handling notes'], ['reason', 'Revision reason'],
];

export function SpecimenMaster({ revision, onClose }: { revision: string; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<{ id?: string; head: number }>();
  const [history, setHistory] = useState<{ head: SpecimenRevision; tab: 'history' | 'usage' | 'compare'; page: number }>();
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [notice, setNotice] = useState('');
  const client = useQueryClient();
  const form = useForm<SpecimenForm>({ defaultValues: empty, resolver: zodResolver(specimenForm) });
  const retry = useRef<{ body: string; key: string } | undefined>(undefined);
  const saving = useRef(false);
  const queryKey = ['specimen-master', revision];
  const list = useQuery({ queryKey: [...queryKey, search, page], retry: false,
    queryFn: ({ signal }) => listSpecimens(revision, search, page, signal) });
  const containers = useQuery({ queryKey: ['container-master', revision, 'picker'], enabled: !!edit, retry: false,
    queryFn: ({ signal }) => listContainers(revision, '', 0, signal) });
  const revisions = useQuery({
    queryKey: [...queryKey, 'history', history?.head.specimenId, history?.page],
    enabled: history?.tab === 'history', retry: false,
    queryFn: ({ signal }) => specimenHistory(revision, history!.head.specimenId, history!.page, signal),
  });
  const usage = useQuery({
    queryKey: [...queryKey, 'usage', history?.head.specimenId],
    enabled: history?.tab === 'usage', retry: false,
    queryFn: ({ signal }) => specimenUsage(revision, history!.head.specimenId, signal),
  });
  const comparison = useQuery({
    queryKey: [...queryKey, 'compare', history?.head.specimenId, compareFrom, compareTo],
    enabled: history?.tab === 'compare' && compareFrom >= 1 && compareTo >= 1, retry: false,
    queryFn: ({ signal }) => compareSpecimens(revision, history!.head.specimenId, compareFrom, compareTo, signal),
  });
  const save = useMutation({
    mutationFn: ({ body, key }: { body: string; key: string }) => saveSpecimen(revision, edit?.id, body, key),
    onSuccess: async item => {
      retry.current = undefined;
      setEdit(undefined);
      setNotice(`Saved ${item.code} revision #${item.revision}.`);
      if (history?.head.specimenId === item.specimenId) setHistory({ head: item, tab: 'history', page: 0 });
      await client.invalidateQueries({ queryKey });
    },
    onSettled: () => { saving.current = false; },
  });
  function discard() {
    return !saving.current && (!edit || !form.formState.isDirty || confirm('Discard unsaved specimen changes?'));
  }
  function open(snapshot?: SpecimenRevision, head = snapshot, adoptContainerId?: string) {
    if (!discard()) return;
    save.reset();
    retry.current = undefined;
    setNotice(adoptContainerId ? 'Loaded newer reusable container revision. Save to adopt.' : '');
    const definition = snapshot?.definition;
    form.reset({ ...empty, code: snapshot?.code ?? '', material: definition?.material ?? '',
      container: definition?.container ?? '',
      containerSourceRevision: adoptContainerId ?? definition?.containerSourceRevision ?? '',
      quantity: definition?.quantity ?? '',
      quantityUnit: definition?.quantityUnit ?? '', instructions: definition?.instructions ?? '',
      handling: definition?.handling ?? '' });
    setEdit({ id: head?.specimenId, head: head?.revision ?? 0 });
  }
  const failure = save.error ?? list.error ?? revisions.error ?? usage.error ?? comparison.error;
  if (isAccessLossError(failure)) return <section>
    <p role="alert">Specimen draft access is unavailable. Refresh your session.</p>
    <button onClick={onClose}>Back to Masters</button>
  </section>;
  return <section className="space-y-4">
    <button disabled={save.isPending} onClick={() => { if (discard()) onClose(); }}>Back to Masters</button>
    <h2>Specimen Master</h2>
    <p>Organization drafts for test configuration. Collection and handling rules require qualified validation before use.</p>
    <label>Search specimens <input type="search" value={search} maxLength={160}
      onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>{' '}
    <button disabled={save.isPending} onClick={() => open()}>New specimen</button>
    {notice && <p role="status">{notice}</p>}
    {failure && <p role="alert">{failure instanceof DraftApiError && failure.status === 409
      ? 'A newer revision exists or the specimen code is already in use. Review the current entry before saving.'
      : formatDraftError(failure)}</p>}
    {list.isPending && <p>Loading specimen drafts…</p>}
    {list.data?.length === 0 && <p>No matching specimens.</p>}
    <table className="w-full text-left">
      <thead><tr><th>Code</th><th>Specimen type</th><th>Container</th><th>Revision</th><th>Actions</th></tr></thead>
      <tbody>{list.data?.map(item => <tr key={item.id}>
        <td>{item.code}</td><td>{item.definition.material}</td>
        <td>{item.containerPin
          ? `${item.definition.container ?? item.containerPin.code} (${item.containerPin.code} #${item.containerPin.pinnedRevision}${item.containerPin.hasNewerRevision ? ` · latest #${item.containerPin.latestRevision}` : ''})`
          : item.definition.container || '—'}</td>
        <td>{item.revision}</td>
        <td className="flex flex-wrap gap-2">
          <button disabled={save.isPending} onClick={() => open(item)}>Edit</button>
          {item.containerPin?.hasNewerRevision && <button disabled={save.isPending}
            onClick={() => open(item, item, item.containerPin!.latestRevisionId)}>
            Adopt container #{item.containerPin.latestRevision}
          </button>}
          <button onClick={() => setHistory({ head: item, tab: 'history', page: 0 })}>History</button>
          <button onClick={() => setHistory({ head: item, tab: 'usage', page: 0 })}>Usage</button>
          <button disabled={item.revision < 2} onClick={() => {
            setCompareFrom(Math.max(1, item.revision - 1));
            setCompareTo(item.revision);
            setHistory({ head: item, tab: 'compare', page: 0 });
          }}>Compare</button>
        </td>
      </tr>)}</tbody>
    </table>
    <button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous specimens</button>{' '}
    <button disabled={list.data?.length !== 25} onClick={() => setPage(page + 1)}>Next specimens</button>
    {edit && <form className="space-y-2" onSubmit={form.handleSubmit(values => {
      if (saving.current) return;
      const { code, reason, containerSourceRevision, ...definition } = values;
      const body = JSON.stringify({ code: code.toUpperCase(), reason, expectedRevision: edit.head,
        definition: { ...definition,
          container: definition.container || null,
          ...(containerSourceRevision ? { containerSourceRevision } : {}),
          quantity: definition.quantity || null,
          quantityUnit: definition.quantityUnit || null,
          handling: definition.handling || null } });
      if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
      saving.current = true;
      save.mutate(retry.current);
    })}>
      <h3>{edit.id ? 'Edit specimen draft' : 'Create specimen draft'}</h3>
      <fieldset disabled={save.isPending}>
        <label className="block">Reusable container (optional){' '}
          <select value={form.watch('containerSourceRevision') ?? ''} onChange={e => {
            const nextId = e.target.value;
            form.setValue('containerSourceRevision', nextId, { shouldDirty: true });
            const picked = containers.data?.find(c => c.id === nextId);
            if (picked) form.setValue('container', picked.definition.name, { shouldDirty: true });
          }}>
            <option value="">Free-text container label (backward-compatible)</option>
            {containers.data?.map(c => (
              <option key={c.id} value={c.id}>{c.code} · {c.definition.name} rev #{c.revision}</option>
            ))}
          </select>
        </label>
        {fields.map(([field, label]) => <label className="block" key={field}>{label}{' '}
          <input {...form.register(field)} readOnly={field === 'code' && !!edit.id}
            inputMode={field === 'quantity' ? 'decimal' : undefined} />
          {form.formState.errors[field] && <span role="alert"> {form.formState.errors[field]?.message}</span>}
        </label>)}
        <button>Save specimen draft</button>{' '}
        <button type="button" onClick={() => { if (discard()) { setEdit(undefined); save.reset(); } }}>Cancel</button>
      </fieldset>
    </form>}
    {history && <section className="space-y-2">
      <h3>{history.head.code} {history.tab === 'history' ? 'revision history' : history.tab === 'usage' ? 'usage' : 'revision comparison'}</h3>
      {history.tab === 'compare' && <div className="space-y-2 text-sm">
        <div className="flex flex-wrap gap-3">
          <label>From revision <input type="number" min={1} value={compareFrom} onChange={e => setCompareFrom(Number(e.target.value) || 1)} /></label>
          <label>To revision <input type="number" min={1} value={compareTo} onChange={e => setCompareTo(Number(e.target.value) || 1)} /></label>
        </div>
        {comparison.data?.changes.length === 0 ? <p>No differences between selected revisions.</p> : (
          <ul>{comparison.data?.changes.map((c, idx) => (
            <li key={idx}><strong>{c.field}</strong> ({c.change}): {c.previousValue ?? '—'} → {c.nextValue ?? '—'}</li>
          ))}</ul>
        )}
      </div>}
      {history.tab === 'usage' && (usage.data?.length === 0 ? <p>No tests pin this specimen.</p> : (
        <ul className="text-sm">{usage.data?.map(u => (
          <li key={`${u.testId}:${u.testRevision}:${u.specimenRevision}`}>
            {u.testCode} · {u.testName} rev #{u.testRevision} pins specimen rev #{u.specimenRevision}
            {u.needsAdoption ? ` (latest #${u.latestSpecimenRevision} available)` : ' (current)'}
          </li>
        ))}</ul>
      ))}
      {history.tab === 'history' && <>
      {revisions.isPending && <p>Loading revisions…</p>}
      {revisions.data?.length === 0 && <p>No revisions on this page.</p>}
      {revisions.data?.map(item => <details key={item.id}>
        <summary>Revision #{item.revision} · {item.definition.material} · {item.reason}</summary>
        <p>Container {item.definition.container || '—'}{item.containerPin ? ` (${item.containerPin.code} #${item.containerPin.pinnedRevision})` : ''}</p>
        <p>Quantity {item.definition.quantity || '—'} {item.definition.quantityUnit}</p>
        {item.definition.instructions && <p>Collection instructions {item.definition.instructions}</p>}
        {item.definition.handling && <p>Handling notes {item.definition.handling}</p>}
        <button disabled={save.isPending} onClick={() => open(item, history.head)}>Copy into new revision</button>
      </details>)}
      <button disabled={history.page === 0} onClick={() => setHistory({ ...history, page: history.page - 1 })}>Previous</button>{' '}
      <button disabled={revisions.data?.length !== 25} onClick={() => setHistory({ ...history, page: history.page + 1 })}>Next</button>{' '}
      </>}
      <button onClick={() => setHistory(undefined)}>Close details</button>
    </section>}
  </section>;
}

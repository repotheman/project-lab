'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DraftApiError, formatDraftError, isAccessLossError } from './api';
import {
  compareContainers,
  containerHistory,
  containerUsage,
  listContainers,
  saveContainer,
  type ContainerRevision,
} from './container-api';

type ContainerEditor = {
  id?: string;
  expectedRevision: number;
  code: string;
  name: string;
  description: string;
  material: string;
  nominalCapacity: string;
  capacityUnit: string;
  closureLabel: string;
  storageLabel: string;
  handlingNote: string;
  reason: string;
};

const INPUT_CLASS = 'rounded border border-border bg-card px-2.5 py-1.5 text-sm text-foreground';
const BTN_CLASS = 'cursor-pointer rounded border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';
const BTN_PRIMARY = 'cursor-pointer rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-50';

function toEditor(item?: ContainerRevision, duplicate = false, latest?: ContainerRevision): ContainerEditor {
  if (!item) {
    return {
      expectedRevision: 0, code: '', name: '', description: '', material: '',
      nominalCapacity: '', capacityUnit: '', closureLabel: '', storageLabel: '', handlingNote: '', reason: '',
    };
  }
  const d = item.definition;
  return {
    id: duplicate ? undefined : item.containerId,
    expectedRevision: duplicate ? 0 : (latest ?? item).revision,
    code: duplicate ? '' : item.code,
    name: d.name,
    description: d.description ?? '',
    material: d.material ?? '',
    nominalCapacity: d.nominalCapacity ?? '',
    capacityUnit: d.capacityUnit ?? '',
    closureLabel: d.closureLabel ?? '',
    storageLabel: d.storageLabel ?? '',
    handlingNote: d.handlingNote ?? '',
    reason: '',
  };
}

export function ContainerMaster({ revision, onClose }: { revision: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const queryKey = ['container-master', revision];
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<ContainerEditor>();
  const [dirty, setDirty] = useState(false);
  const [details, setDetails] = useState<{ item: ContainerRevision; tab: 'history' | 'usage' | 'compare' }>();
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const retry = useRef<{ body: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);

  const list = useQuery({
    queryKey: [...queryKey, search, page],
    retry: false,
    queryFn: ({ signal }) => listContainers(revision, search, page, signal),
  });
  const history = useQuery({
    queryKey: [...queryKey, 'history', details?.item.containerId],
    enabled: details?.tab === 'history',
    retry: false,
    queryFn: ({ signal }) => containerHistory(revision, details!.item.containerId, 0, signal),
  });
  const usage = useQuery({
    queryKey: [...queryKey, 'usage', details?.item.containerId],
    enabled: details?.tab === 'usage',
    retry: false,
    queryFn: ({ signal }) => containerUsage(revision, details!.item.containerId, signal),
  });
  const comparison = useQuery({
    queryKey: [...queryKey, 'compare', details?.item.containerId, compareFrom, compareTo],
    enabled: details?.tab === 'compare' && compareFrom >= 1 && compareTo >= 1,
    retry: false,
    queryFn: ({ signal }) => compareContainers(revision, details!.item.containerId, compareFrom, compareTo, signal),
  });

  const save = useMutation({
    mutationFn: ({ body, key }: { body: string; key: string }) => saveContainer(revision, editor?.id, body, key),
    onSuccess: async saved => {
      retry.current = undefined;
      setEditor(undefined);
      setDirty(false);
      setNotice(`Saved container ${saved.code} revision #${saved.revision}.`);
      setError('');
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: failure => {
      if (failure instanceof DraftApiError && failure.status === 409) {
        setError('Container code already exists or a newer revision was saved concurrently. Reload and retry.');
      } else {
        setError(formatDraftError(failure));
      }
    },
    onSettled: () => { submitting.current = false; },
  });

  function allowDiscard() {
    return !submitting.current && (!editor || !dirty || confirm('Discard unsaved container changes?'));
  }

  function update(patch: Partial<ContainerEditor>) {
    setDirty(true);
    setEditor(prev => (prev ? { ...prev, ...patch } : prev));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editor || submitting.current) return;
    const code = editor.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,24}$/.test(code) || !editor.name.trim() || !editor.reason.trim()) {
      setError('Code, name, and revision reason are required.');
      return;
    }
    const cap = editor.nominalCapacity.trim();
    const capUnit = editor.capacityUnit.trim();
    if (Boolean(cap) !== Boolean(capUnit)) {
      setError('Provide both nominal capacity and unit, or leave both blank.');
      return;
    }
    if (cap && (!/^[0-9]+(?:\.[0-9]+)?$/.test(cap) || !/[1-9]/.test(cap))) {
      setError('Nominal capacity must be a positive decimal.');
      return;
    }
    const body = JSON.stringify({
      code,
      expectedRevision: editor.expectedRevision,
      reason: editor.reason.trim(),
      definition: {
        name: editor.name.trim(),
        description: editor.description.trim() || null,
        material: editor.material.trim() || null,
        nominalCapacity: cap || null,
        capacityUnit: capUnit || null,
        closureLabel: editor.closureLabel.trim() || null,
        storageLabel: editor.storageLabel.trim() || null,
        handlingNote: editor.handlingNote.trim() || null,
      },
    });
    if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
    setError('');
    submitting.current = true;
    save.mutate(retry.current);
  }

  const queryError = list.error ?? history.error ?? usage.error ?? comparison.error;
  if (isAccessLossError(queryError) || isAccessLossError(save.error)) {
    return (
      <section className="space-y-3">
        <p role="alert">Container Master access is unavailable. Refresh your session.</p>
        <button className={BTN_CLASS} onClick={onClose}>Back to Masters</button>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Container Master (draft)</h2>
          <p className="text-xs text-muted-foreground">
            Reusable generic container metadata configured by your laboratory. Existing free-text specimen values remain preserved.
          </p>
        </div>
        <button className={BTN_CLASS} disabled={save.isPending} onClick={() => { if (allowDiscard()) onClose(); }}>
          Back to Masters
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold">
          Search containers
          <input type="search" className={INPUT_CLASS} maxLength={160} value={search}
            onChange={e => { setSearch(e.target.value); setPage(0); }} />
        </label>
        <button className={BTN_PRIMARY} disabled={save.isPending} onClick={() => {
          if (!allowDiscard()) return;
          retry.current = undefined;
          setEditor(toEditor());
          setDirty(false);
          setError('');
          setNotice('');
        }}>New container</button>
      </div>

      {notice && <p role="status" className="rounded border border-success/40 bg-emerald-50 p-2 text-sm text-success">{notice}</p>}
      {queryError && <p role="alert" className="rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">{formatDraftError(queryError)}</p>}
      {list.isPending && <p role="status">Loading containers…</p>}
      {list.data?.length === 0 && <p className="text-sm text-muted-foreground">No matching containers.</p>}

      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs uppercase text-muted-foreground">
            <th className="py-2">Code</th><th>Name</th><th>Capacity</th><th>Closure</th><th>Revision</th><th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {list.data?.map(item => (
            <tr key={item.id} className="border-b border-border/60">
              <td className="py-2 font-mono">{item.code}</td>
              <td>{item.definition.name}</td>
              <td>{item.definition.nominalCapacity ? `${item.definition.nominalCapacity} ${item.definition.capacityUnit}` : '—'}</td>
              <td>{item.definition.closureLabel ?? '—'}</td>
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
                <button className={BTN_CLASS} onClick={() => setDetails({ item, tab: 'usage' })}>Usage</button>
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
        <button className={BTN_CLASS} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous containers</button>
        <button className={BTN_CLASS} disabled={list.data?.length !== 25} onClick={() => setPage(page + 1)}>Next containers</button>
      </div>

      {editor && (
        <form onSubmit={submit} className="space-y-3 rounded-md border border-border bg-card p-4">
          <h3 className="text-base font-semibold">
            {editor.id ? `Revise ${editor.code} (base #${editor.expectedRevision})` : 'Create container draft'}
          </h3>
          {error && <p role="alert" className="rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">{error}</p>}
          <fieldset disabled={save.isPending} className="grid gap-3 md:grid-cols-2">
            <label className="grid gap-1 text-xs font-semibold">
              Container code
              <input className={`${INPUT_CLASS} font-mono uppercase`} readOnly={!!editor.id} required maxLength={24}
                value={editor.code} onChange={e => update({ code: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Container name
              <input className={INPUT_CLASS} required maxLength={160}
                value={editor.name} onChange={e => update({ name: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold md:col-span-2">
              Description (optional)
              <input className={INPUT_CLASS} maxLength={500}
                value={editor.description} onChange={e => update({ description: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Generic material label (optional)
              <input className={INPUT_CLASS} maxLength={120}
                value={editor.material} onChange={e => update({ material: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Closure label (optional)
              <input className={INPUT_CLASS} maxLength={120}
                value={editor.closureLabel} onChange={e => update({ closureLabel: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Nominal capacity (optional)
              <input className={`${INPUT_CLASS} font-mono`} inputMode="decimal" maxLength={32}
                value={editor.nominalCapacity} onChange={e => update({ nominalCapacity: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Capacity unit (optional)
              <input className={INPUT_CLASS} maxLength={64}
                value={editor.capacityUnit} onChange={e => update({ capacityUnit: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Storage label (optional)
              <input className={INPUT_CLASS} maxLength={120}
                value={editor.storageLabel} onChange={e => update({ storageLabel: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Handling note (optional)
              <input className={INPUT_CLASS} maxLength={500}
                value={editor.handlingNote} onChange={e => update({ handlingNote: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold md:col-span-2">
              Revision reason
              <input className={INPUT_CLASS} required maxLength={500}
                value={editor.reason} onChange={e => update({ reason: e.target.value })} />
            </label>
            <div className="flex gap-2 md:col-span-2">
              <button type="submit" className={BTN_PRIMARY} disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save container draft'}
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
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">{details.item.code} — {details.tab}</h3>
            <button className={BTN_CLASS} onClick={() => setDetails(undefined)}>Close</button>
          </div>
          {details.tab === 'history' && (
            <ul className="space-y-1 text-xs">
              {history.data?.map(h => (
                <li key={h.id} className="rounded border border-border bg-background p-2">
                  <strong>Revision #{h.revision}</strong> · {h.definition.name} · {h.reason}{' '}
                  <button className={BTN_CLASS} onClick={() => {
                    if (!allowDiscard()) return;
                    setEditor(toEditor(h, false, details.item));
                    setDirty(true);
                  }}>Copy into new revision</button>
                </li>
              ))}
            </ul>
          )}
          {details.tab === 'usage' && usage.data && (
            <div className="space-y-2 text-xs">
              <h4 className="font-semibold">Specimens pinned ({usage.data.specimens.length})</h4>
              {usage.data.specimens.length === 0 ? <p className="text-muted-foreground">None pinned.</p> : (
                <ul className="list-disc pl-5">
                  {usage.data.specimens.map(s => (
                    <li key={`${s.specimenRevisionId}:${s.pinnedContainerRevision}`}>
                      {s.code} ({s.material}) rev #{s.specimenRevision} · pinned container #{s.pinnedContainerRevision}
                      {s.needsAdoption ? ` — newer #${s.latestContainerRevision} requires explicit adoption` : ' (current)'}
                    </li>
                  ))}
                </ul>
              )}
              <h4 className="font-semibold">Tests pinned ({usage.data.tests.length})</h4>
              {usage.data.tests.length === 0 ? <p className="text-muted-foreground">None pinned.</p> : (
                <ul className="list-disc pl-5">
                  {usage.data.tests.map(t => (
                    <li key={`${t.testRevisionId}:${t.pinnedContainerRevision}`}>
                      {t.code} ({t.name}) rev #{t.testRevision} · pinned container #{t.pinnedContainerRevision}
                      {t.needsAdoption ? ` — newer #${t.latestContainerRevision} requires explicit adoption` : ' (current)'}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {details.tab === 'compare' && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap gap-3">
                <label>From revision <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareFrom}
                  onChange={e => setCompareFrom(Number(e.target.value) || 1)} /></label>
                <label>To revision <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareTo}
                  onChange={e => setCompareTo(Number(e.target.value) || 1)} /></label>
              </div>
              {comparison.data?.changes.length === 0 ? <p>No differences between selected revisions.</p> : (
                <ul className="space-y-1">
                  {comparison.data?.changes.map((c, idx) => (
                    <li key={idx} className="rounded border border-border bg-background p-2">
                      <strong>{c.field}</strong> ({c.change}): {c.previousValue ?? '—'} → {c.nextValue ?? '—'}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
    </section>
  );
}

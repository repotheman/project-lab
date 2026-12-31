'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, ConfirmDialog, DataTable, EmptyState } from '@/components/ui';
import { AlertTriangleIcon, CheckCircleIcon, SearchIcon } from '@/components/pilot/icons';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';

export type Task = {
  item: string;
  order: string;
  patientNumber: string;
  patientName: string;
  testCode: string;
  testName: string;
  department: string;
  departmentName: string;
  urgent: boolean;
  bookedAt: string;
  dueAt: string | null;
  state: string;
  samples: string[];
  entryAllowed: boolean;
  submitAllowed: boolean;
  cancelled: boolean;
  clinicalState?: string;
  requirements: {
    id: string | null;
    material: string | null;
    sampleNumber: string | null;
    state: string;
    entryAllowed: boolean;
    submitAllowed: boolean;
  }[];
};
type Value = { value: string; flag: string; unit?: string; reference?: string; calculated: boolean };
type Evaluation = { values: Record<string, Value>; errors: Record<string, string> };
export type Revision = {
  id: string;
  actor: string;
  revision: number;
  state: string;
  recordedAt: string;
  evidence: {
    manual: Record<string, string>;
    observations?: string;
    values: Record<string, Value>;
    specimens: { specimen: string }[];
    configuration?: {
      birthDate?: string | null;
      sex?: string | null;
      definition?: { parameters?: { code: string; formula?: string }[] };
    };
    formulaGrammar?: string;
  };
};
export type View = {
  task: Task;
  current: Revision | null;
  correction?: { id: string; action: string; reason: string };
  entryBlocker?: string | null;
  submissionBlocker?: string | null;
  specimens: {
    requirement: string;
    specimen: string | null;
    state: string | null;
    sampleNumber: string | null;
    collectedAt?: string | null;
    receivedAt?: string | null;
    processedAt?: string | null;
  }[];
  parameters: {
    code: string;
    label: string;
    kind: string;
    unit: string | null;
    options: string[];
    required: boolean;
    references: string[];
  }[];
};

type QueueBucket = 'ALL' | 'READY' | 'DRAFTS' | 'SUBMITTED' | 'WAITING';

export const blockerMessage = (code: string | null | undefined): string | null => {
  if (!code) return null;
  return (
    ({
      ORDER_CANCELLED: 'This order was cancelled. Result entry and submission are unavailable.',
      RESULT_CONFIGURATION_REQUIRED:
        'Result entry is unavailable for this test. Ask an authorized administrator to review its parameter configuration.',
      RESULT_ALREADY_SUBMITTED:
        'This result has already been submitted for clinical review.',
      RESULT_SPECIMEN_UNAVAILABLE:
        'Required specimen evidence is incomplete. Complete collection, receipt, and processing before entering or submitting results.',
      RESULT_DRAFT_REQUIRED:
        'Save a result draft before submitting for verification.',
    } as Record<string, string>)[code] ?? code.replace(/^RESULT_/, '').replaceAll('_', ' ').toLowerCase()
  );
};

const accessFailure = (error: unknown) =>
  error instanceof CommercialApiError &&
  ([401, 403].includes(error.status) || (error.status === 409 && !error.code?.startsWith('RESULT_')));

function specimenProgress(requirement: Task['requirements'][number]) {
  switch (requirement.state) {
    case 'PENDING_COLLECTION':
      return 'Awaiting collection';
    case 'REPLACEMENT_PENDING':
      return 'Awaiting replacement specimen collection';
    case 'COLLECTED':
      return 'Awaiting laboratory receipt';
    case 'PROCESSING':
      return 'Processing · finish before submission';
    case 'REJECTED':
      return 'Rejected specimen · arrange recollection';
    default:
      if (!requirement.entryAllowed) return 'Review specimen evidence';
      return requirement.submitAllowed ? 'Ready' : 'Processing required before submission';
  }
}

function initials(name?: string) {
  if (!name) return 'PT';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const message = (error: unknown) =>
  error instanceof CommercialApiError
    ? error.status === 409
      ? 'The draft or specimen changed. Review the latest evidence before saving again.'
      : error.status === 422
        ? 'Review the supplied values and configuration before continuing.'
        : 'Laboratory access is unavailable. Check your session and branch permissions.'
    : 'The request could not be completed.';

const fieldMessage = (code: string) =>
  ({
    RESULT_VALUE_REQUIRED: 'Enter a value.',
    RESULT_INVALID_VALUE: 'Check the configured value format, precision or options.',
    RESULT_PARAMETER_CONFIGURATION_INVALID: 'Review the pinned parameter type, options, formula or precision.',
    RESULT_REFERENCE_UNRESOLVED: 'Applicable reference information needs review.',
    RESULT_CALCULATION_PRECISION: 'The calculation exceeds the configured precision.',
  } as Record<string, string>)[code] ?? code.replace(/^RESULT_/, '').replaceAll('_', ' ').toLowerCase();

type WorklistProps = {
  context: string;
  canRead: boolean;
  canEnter: boolean;
  close: () => void;
  initialSample?: string;
  onInitialSampleConsumed?: () => void;
};

export function ManualResults(props: WorklistProps) {
  const [accessLost, setAccessLost] = useState(false);
  const onAccessLost = useCallback(() => setAccessLost(true), []);
  if (accessLost)
    return (
      <section className="space-y-3 rounded-[12px] border border-border bg-card p-6">
        <Alert tone="danger" role="alert">
          Laboratory access changed. Refresh your session to check your current permissions.
        </Alert>
        <Button onClick={() => window.location.reload()}>Refresh session</Button>
      </section>
    );
  return <Worklist {...props} onAccessLost={onAccessLost} />;
}

function Worklist({
  context,
  canRead,
  canEnter,
  close,
  onAccessLost,
  initialSample,
  onInitialSampleConsumed,
}: WorklistProps & { onAccessLost: () => void }) {
  const [openingSample] = useState(initialSample);
  const [filters, setFilters] = useState(() =>
    initialSample ? new URLSearchParams({ q: initialSample }).toString() : '',
  );
  useEffect(() => {
    if (onInitialSampleConsumed) onInitialSampleConsumed();
  }, [onInitialSampleConsumed]);
  const [page, setPage] = useState(0);
  const [bucket, setBucket] = useState<QueueBucket>('ALL');
  const [item, setItem] = useState<string>();
  const [autoRefresh, setAutoRefresh] = useState(true);
  const lastItem = useRef<HTMLButtonElement | null>(null);

  const result = useQuery({
    queryKey: ['laboratory-worklist', context, filters, bucket, page],
    gcTime: 0,
    retry: false,
    refetchInterval: autoRefresh && !item ? 15000 : false,
    queryFn: async ({ signal }) => {
      const qs = new URLSearchParams(filters);
      if (bucket !== 'ALL') qs.set('bucket', bucket);
      qs.set('page', String(page));
      return (await getJson('worklist?' + qs.toString(), context, signal)) as Task[];
    },
  });

  const departments = useQuery({
    queryKey: ['laboratory-departments', context],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      (await getJson('worklist/departments', context, signal)) as { id: string; name: string }[],
  });

  const scrollPosition = useRef({ x: 0, y: 0 });
  const denied = accessFailure(result.error) || accessFailure(departments.error);
  useEffect(() => {
    if (denied) onAccessLost();
  }, [denied, onAccessLost]);
  if (denied) return null;

  const allRows = result.data ?? [];
  const visibleRows = allRows;

  return (
    <section aria-label="Laboratory worklist" className="space-y-4">
      <div hidden={!!item} className="space-y-4">
        {/* Header matching 04-worklist.png */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl font-bold tracking-[-0.025em] text-foreground">
              Laboratory worklist
            </h2>
            <Badge tone="mint">Demo</Badge>
          </div>
          <Button variant="ghost" size="sm" onClick={close}>
            Back to workspace
          </Button>
        </div>

        {/* Filter bar card */}
        <form
          className="flex flex-wrap items-end gap-2.5 rounded-[12px] border border-border bg-card p-3.5"
          onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            setFilters(
              new URLSearchParams(
                [...values]
                  .filter(([, value]) => value !== '')
                  .map(([key, value]) => [key, String(value)]),
              ).toString(),
            );
            setPage(0);
          }}
        >
          <div className="min-w-[220px] flex-1">
            <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
              <span className="sr-only">Patient, test, order or barcode</span>
              <div className="flex h-9 items-center gap-2 rounded-[8px] border border-border bg-background px-2.5">
                <SearchIcon size={14} className="shrink-0 text-muted-foreground" />
                <input
                  name="q"
                  aria-label="Patient, test, order or barcode"
                  placeholder="Scan barcode or search patient or test"
                  maxLength={160}
                  defaultValue={openingSample}
                  className="w-full border-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>
            </label>
          </div>

          <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
            Department
            <select
              name="departmentId"
              className="h-9 min-w-[130px] rounded-[8px] border border-border bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">All</option>
              {(departments.data ?? []).map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
            Priority
            <select
              name="urgent"
              className="h-9 min-w-[100px] rounded-[8px] border border-border bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">All</option>
              <option value="true">Urgent</option>
              <option value="false">Routine</option>
            </select>
          </label>

          <details className="text-xs">
            <summary className="flex h-9 cursor-pointer select-none items-center rounded-[8px] border border-border bg-background px-3 font-medium text-foreground hover:bg-[var(--lb-hover-bg)]">
              Dates
            </summary>
            <div className="mt-2 flex flex-wrap gap-2 rounded-[8px] border border-border bg-card p-2.5">
              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                Booked from (UTC)
                <input
                  type="date"
                  name="from"
                  className="h-8 rounded border border-border bg-background px-2 text-xs text-foreground"
                />
              </label>
              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                Booked through (UTC)
                <input
                  type="date"
                  name="through"
                  className="h-8 rounded border border-border bg-background px-2 text-xs text-foreground"
                />
              </label>
            </div>
          </details>

          <Button type="submit" variant="primary" size="sm" className="h-9">
            Find tests
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-9"
            onClick={() => void result.refetch()}
          >
            Refresh worklist
          </Button>
        </form>

        {/* Bucket tabs (strictly scoped to loaded page rows; no fake global counts) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
          <div role="tablist" aria-label="Worklist status filter" className="flex flex-wrap gap-1">
            {(
              [
                ['ALL', 'All'],
                ['READY', 'Ready'],
                ['DRAFTS', 'Drafts'],
                ['WAITING', 'Waiting'],
                ['SUBMITTED', 'Submitted'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                data-lb-control="true"
                aria-selected={bucket === value}
                onClick={() => {
                  setBucket(value);
                  setPage(0);
                }}
                className={
                  bucket === value
                    ? 'cursor-pointer rounded-[8px] bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground'
                    : 'cursor-pointer rounded-[8px] px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-[var(--lb-hover-bg)] hover:text-foreground'
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={event => setAutoRefresh(event.target.checked)}
              />
              Auto-refresh
            </label>
            {result.dataUpdatedAt > 0 && (
              <span className="lb-tabular">
                Last refreshed {new Date(result.dataUpdatedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>

        {result.isPending && <p role="status" className="text-xs text-muted-foreground">Loading laboratory worklist.</p>}
        {result.error && <Alert tone="danger" role="alert">{message(result.error)}</Alert>}
        {departments.error && (
          <Alert tone="warning" role="alert">
            Department filters are unavailable. {message(departments.error)}
          </Alert>
        )}
        {result.isSuccess && visibleRows.length === 0 && (
          <EmptyState
            title="No matching tests"
            description="Try another filter, switch status tab, or refresh the worklist."
          />
        )}

        {visibleRows.length > 0 && (
          <div className="overflow-hidden rounded-[12px] border border-border bg-card">
            <DataTable ariaLabel="Laboratory tests" className="rounded-none border-0 [&_td]:px-4 [&_td]:py-3 [&_th]:bg-[var(--lb-surface-subtle)] [&_th]:px-4 [&_th]:py-2.5">
              <thead className="border-b border-border text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                <tr>
                  <th scope="col">Patient</th>
                  <th scope="col">Test</th>
                  <th scope="col">Specimen</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Due</th>
                  <th scope="col" className="text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRows.map(row => {
                  const statusLabel = row.cancelled
                    ? 'Cancelled'
                    : ({
                        RETURNED: 'Returned for correction',
                        AMENDMENT_REQUESTED: 'Amendment requested',
                        CORRECTIVE_DRAFT: 'Corrective draft',
                        VERIFIED: 'Verified',
                        AUTHORIZED: 'Authorized',
                      } as Record<string, string>)[row.clinicalState ?? ''] ??
                      (row.state === 'SUBMITTED'
                        ? 'Submitted for verification'
                        : row.state === 'DRAFT'
                          ? row.entryAllowed
                            ? 'Draft saved'
                            : 'Draft saved · entry blocked'
                          : row.entryAllowed
                            ? 'Ready for result entry'
                            : 'Entry blocked');
                  const isOverdue =
                    row.dueAt &&
                    row.state === 'PENDING' &&
                    !row.cancelled &&
                    Date.parse(row.dueAt) < Date.now();
                  return (
                    <tr
                      key={row.item}
                      className={
                        row.entryAllowed && row.state === 'PENDING'
                          ? 'hover:bg-mint-soft/45 dark:hover:bg-mint-soft'
                          : 'hover:bg-[var(--lb-hover-bg)]'
                      }
                    >
                      <td>
                        <div className="flex items-center gap-2.5">
                          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint-soft text-[11px] font-bold text-foreground ring-1 ring-mint-border">
                            {initials(row.patientName)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground">{row.patientName}</p>
                            <p className="lb-mono text-[11px] text-muted-foreground">
                              {row.patientNumber}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td>
                        <p className="font-medium text-foreground">{row.testName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.testCode} · {row.departmentName}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                          {statusLabel}
                        </p>
                      </td>

                      <td className="text-xs">
                        {row.cancelled ? (
                          <Badge tone="danger">Cancelled</Badge>
                        ) : (
                          <ul className="space-y-1">
                            {row.requirements.map(requirement => (
                              <li key={requirement.id ?? 'unresolved'} className="space-y-0.5">
                                {requirement.sampleNumber && (
                                  <span className="lb-mono block font-medium text-foreground">
                                    {requirement.sampleNumber}
                                  </span>
                                )}
                                <Badge
                                  tone={
                                    requirement.submitAllowed
                                      ? 'mint'
                                      : requirement.state === 'REJECTED'
                                        ? 'danger'
                                        : 'neutral'
                                  }
                                >
                                  {requirement.submitAllowed ? '✓ Ready' : specimenProgress(requirement)}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>

                      <td>
                        <Badge tone={row.urgent ? 'warning' : 'neutral'}>
                          {row.urgent ? 'Urgent' : 'Routine'}
                        </Badge>
                      </td>

                      <td className="lb-tabular text-xs text-muted-foreground">
                        {row.dueAt ? (
                          <div className="space-y-1">
                            <time dateTime={row.dueAt}>
                              {new Date(row.dueAt).toLocaleString(undefined, {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </time>
                            {isOverdue && <Badge tone="warning">Overdue</Badge>}
                          </div>
                        ) : (
                          <span>Unconfigured</span>
                        )}
                      </td>

                      <td className="text-right">
                        {canRead && (
                          <Button
                            data-worklist-row
                            variant={row.entryAllowed ? 'primary' : 'secondary'}
                            size="sm"
                            aria-label={`Open ${row.testCode}`}
                            onKeyDown={event => {
                              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                              event.preventDefault();
                              const buttons = Array.from(
                                event.currentTarget
                                  .closest('table')
                                  ?.querySelectorAll<HTMLButtonElement>('[data-worklist-row]') ?? [],
                              );
                              buttons[
                                buttons.indexOf(event.currentTarget) + (event.key === 'ArrowUp' ? -1 : 1)
                              ]?.focus();
                            }}
                            onClick={event => {
                              lastItem.current = event.currentTarget;
                              scrollPosition.current = { x: window.scrollX, y: window.scrollY };
                              setItem(row.item);
                            }}
                          >
                            {row.entryAllowed ? 'Enter results →' : `Open ${row.testCode}`}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
              <span>
                Showing {visibleRows.length} of {allRows.length} on page {page + 1}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous page
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={allRows.length < 25}
                  onClick={() => setPage(page + 1)}
                >
                  Next page
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {item && (
        <ResultEditor
          key={item}
          context={context}
          item={item}
          canEnter={canEnter}
          onAccessLost={onAccessLost}
          back={() => {
            setItem(undefined);
            void result.refetch();
            requestAnimationFrame(() => {
              window.scrollTo(scrollPosition.current.x, scrollPosition.current.y);
              lastItem.current?.focus({ preventScroll: true });
            });
          }}
        />
      )}
    </section>
  );
}

function ResultEditor({
  context,
  item,
  canEnter,
  back,
  onAccessLost,
}: {
  context: string;
  item: string;
  canEnter: boolean;
  back: () => void;
  onAccessLost: () => void;
}) {
  const path = 'order-items/' + item + '/';
  const [editorVersion, setEditorVersion] = useState(0);
  const query = useQuery({
    queryKey: ['manual-result', context, item],
    gcTime: 0,
    retry: false,
    refetchInterval: 15000,
    queryFn: async ({ signal }) => (await getJson(path + 'result-draft', context, signal)) as View,
  });
  useEffect(() => {
    if (accessFailure(query.error)) onAccessLost();
  }, [query.error, onAccessLost]);
  if (accessFailure(query.error)) return null;
  async function reload() {
    const latest = await query.refetch({ throwOnError: true });
    if (latest.data) setEditorVersion(version => version + 1);
  }
  return query.data ? (
    <DraftForm
      key={editorVersion}
      view={query.data}
      path={path}
      context={context}
      canEnter={canEnter}
      back={back}
      onAccessLost={onAccessLost}
      reload={reload}
    />
  ) : (
    <div className="space-y-3">
      <Button variant="ghost" size="sm" onClick={back}>
        Return to worklist
      </Button>
      {query.error ? (
        <Alert tone="danger" role="alert">
          {message(query.error)}
        </Alert>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          Opening result.
        </p>
      )}
    </div>
  );
}

function DraftForm({
  view,
  path,
  context,
  canEnter,
  back,
  reload,
  onAccessLost,
}: {
  view: View;
  path: string;
  context: string;
  canEnter: boolean;
  back: () => void;
  reload: () => Promise<void>;
  onAccessLost: () => void;
}) {
  const [values, setValues] = useState(view.current?.evidence.manual ?? {});
  const [observations, setObservations] = useState(view.current?.evidence.observations ?? '');
  const [dirty, setDirty] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [history, setHistory] = useState<Revision[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [evaluation, setEvaluation] = useState<Evaluation>();
  const [openedRevision] = useState(view.current?.revision ?? 0);
  const [confirmation, setConfirmation] = useState<'submit' | 'discard' | 'reload'>();
  const fields = useRef<HTMLFormElement>(null);
  const attempt = useRef<{ fingerprint: string; key: string }>(null);
  const active = useRef(false);
  const stale = openedRevision !== (view.current?.revision ?? 0);
  const editable =
    canEnter && view.task.entryAllowed && (view.current?.state !== 'SUBMITTED' || !!view.correction);
  const specimens = [...new Set(view.specimens.flatMap(s => (s.specimen ? [s.specimen] : [])))];
  const previous = new Set(view.current?.evidence.specimens.map(s => s.specimen) ?? []);
  const needsReview =
    !!view.current && (specimens.length !== previous.size || specimens.some(id => !previous.has(id)));
  const payload = { expectedRevision: openedRevision, values, observations, specimens };
  const preview = JSON.stringify(payload);

  useEffect(() => {
    fields.current?.querySelector<HTMLElement>('[data-result-input]:enabled')?.focus();
  }, []);

  useEffect(() => {
    if (!editable || !dirty || stale) return;
    let current = true;
    const timer = setTimeout(() => {
      void mutateJson('POST', path + 'result-preview', context, JSON.parse(preview))
        .then(response => {
          if (current) setEvaluation(response as Evaluation);
        })
        .catch(error => {
          if (current) {
            if (accessFailure(error)) onAccessLost();
            else setError(message(error));
          }
        });
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [context, dirty, editable, onAccessLost, path, preview, stale]);

  useEffect(() => {
    if (!dirty && !pending) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    const exit = (event: Event) => {
      if (pending || !window.confirm('Discard unsaved result changes?')) event.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    window.addEventListener('staff-exit', exit);
    return () => {
      window.removeEventListener('beforeunload', guard);
      window.removeEventListener('staff-exit', exit);
    };
  }, [dirty, pending]);

  function change(code: string, value: string) {
    const next = { ...values };
    if (value) next[code] = value;
    else delete next[code];
    setValues(next);
    setDirty(true);
    setError('');
    setEvaluation(undefined);
  }

  async function refresh() {
    try {
      await reload();
    } catch (failure) {
      if (accessFailure(failure)) onAccessLost();
      else setError('Could not reload the result. Try again.');
    }
  }

  async function write(submit: boolean, confirmed = false) {
    if (active.current || stale || !editable || (needsReview && !reviewed)) return;
    if (submit && (dirty || view.current?.state !== 'DRAFT' || !view.task.submitAllowed)) return;
    const operation = submit ? 'submit' : 'result-draft';
    const body = submit ? { expectedRevision: payload.expectedRevision, specimens } : payload;
    const fingerprint = operation + JSON.stringify(body);
    if (attempt.current?.fingerprint !== fingerprint) {
      attempt.current = { fingerprint, key: crypto.randomUUID() };
    }
    active.current = true;
    setPending(true);
    setError('');
    try {
      if (submit && !confirmed) {
        const checked = (await mutateJson(
          'POST',
          path + 'result-preview?submission=true',
          context,
          payload,
        )) as Evaluation;
        setEvaluation(checked);
        if (Object.keys(checked.errors).length) {
          requestAnimationFrame(() =>
            fields.current?.querySelector<HTMLElement>('[aria-invalid=true], [data-missing=true]')?.focus(),
          );
          return;
        }
        setConfirmation('submit');
        return;
      }
      await mutateJson(submit ? 'POST' : 'PUT', path + operation, context, body, attempt.current.key);
      setDirty(false);
      await refresh();
    } catch (error) {
      if (accessFailure(error)) {
        onAccessLost();
        return;
      }
      setError(message(error));
      if (error instanceof CommercialApiError && error.status === 422) {
        try {
          setEvaluation(
            (await mutateJson(
              'POST',
              path + 'result-preview' + (submit ? '?submission=true' : ''),
              context,
              payload,
            )) as Evaluation,
          );
        } catch (previewError) {
          if (accessFailure(previewError)) onAccessLost();
        }
      }
      fields.current?.querySelector<HTMLElement>('[aria-invalid=true], [data-missing=true]')?.focus();
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  function keys(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' || event.target instanceof HTMLTextAreaElement) return;
    if (!(event.target instanceof HTMLElement) || !event.target.matches('[data-result-input]')) return;
    event.preventDefault();
    const inputs = Array.from(
      fields.current?.querySelectorAll<HTMLElement>('[data-result-input]:enabled') ?? [],
    );
    inputs[inputs.indexOf(event.target) + 1]?.focus();
  }

  return (
    <section aria-label="Result entry" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">Worklist / Result entry</p>
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl font-bold tracking-[-0.025em] text-foreground">Result entry</h2>
            <Badge tone="mint">Demo</Badge>
          </div>
        </div>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => (dirty ? setConfirmation('discard') : back())}>
          Return to worklist
        </Button>
      </div>

      {/* Patient & Specimen Identity Strip (matching 05-result-entry.png) */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-border bg-card px-5 py-3.5 md:sticky md:top-14 md:z-10">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mint-soft text-sm font-bold text-foreground ring-1 ring-mint-border">
            {initials(view.task.patientName)}
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{view.task.patientName}</p>
            <p className="lb-mono text-xs text-muted-foreground">{view.task.patientNumber}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="lb-mono text-muted-foreground">
            {view.task.requirements.map(r => r.sampleNumber ?? 'Missing specimen').join(' · ')}
          </span>
          {view.task.urgent && <Badge tone="warning">Urgent</Badge>}
          <span role="status">
            <Badge tone={dirty ? 'warning' : view.current?.state === 'SUBMITTED' ? 'mint' : 'neutral'}>
              {dirty
                ? 'Unsaved changes'
                : view.current
                  ? (view.current.state === 'DRAFT' ? 'Draft' : 'Submitted') + ' revision ' + openedRevision
                  : 'No saved draft'}
            </Badge>
          </span>
        </div>
      </header>

      {view.correction && (
        <Alert tone="warning" role="status">
          {view.correction.action === 'AMEND' ? 'Amendment reason: ' : 'Correction reason: '}
          {view.correction.reason}
        </Alert>
      )}
      {(view.entryBlocker || !view.task.entryAllowed) && (
        <Alert tone="warning" role="status">
          {blockerMessage(view.entryBlocker) ??
            'Result entry is blocked by current specimen evidence.'}{' '}
          {view.entryBlocker === 'RESULT_SPECIMEN_UNAVAILABLE' || !view.entryBlocker
            ? view.task.requirements.map(r => specimenProgress(r)).join(' · ')
            : ''}
        </Alert>
      )}
      {!view.entryBlocker &&
        view.task.entryAllowed &&
        view.submissionBlocker &&
        view.submissionBlocker !== 'RESULT_ALREADY_SUBMITTED' && (
          <Alert tone="info" role="status">
            {blockerMessage(view.submissionBlocker)}
          </Alert>
        )}
      {needsReview && (
        <label className="flex items-center gap-2 rounded-[10px] border border-[var(--lb-amber-border)] bg-[var(--lb-amber-bg)] px-4 py-2.5 text-xs font-medium text-[var(--lb-amber-text)]">
          <input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
          I reviewed the changed specimen evidence and the values for this draft.
        </label>
      )}
      {(error || stale) && (
        <Alert tone="warning" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {stale ? 'A newer revision is available. Review it before saving or submitting.' : error}{' '}
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => (dirty ? setConfirmation('reload') : void refresh())}
          >
            Reload latest
          </Button>
        </Alert>
      )}

      {/* Main Parameter Entry Card */}
      <form ref={fields} onKeyDown={keys} onSubmit={(event: FormEvent) => event.preventDefault()} className="space-y-4">
        <div className="overflow-hidden rounded-[12px] border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
            <div className="space-y-0.5">
              <h3 className="text-base font-semibold text-foreground">
                {view.task.testCode} · {view.task.testName}
              </h3>
              <p className="text-xs text-muted-foreground">
                <kbd className="rounded border border-border bg-[var(--lb-surface-subtle)] px-1.5 py-0.5 font-sans text-[11px] font-medium text-foreground">
                  Tab
                </kbd>{' '}
                to move between results · Enter moves to next field
              </p>
            </div>
            <Badge tone={view.current?.state === 'SUBMITTED' ? 'mint' : 'neutral'}>
              {view.current?.state === 'SUBMITTED' ? 'Submitted' : 'Draft'}
            </Badge>
          </div>

          {view.parameters.length === 0 ? (
            <div className="p-5">
              <Alert tone="warning" role="status" icon={<AlertTriangleIcon size={15} />}>
                Result entry is unavailable for this test. Ask an authorized administrator to review its
                parameter configuration.
              </Alert>
            </div>
          ) : (
            <DataTable
              ariaLabel="Result parameters"
              className="rounded-none border-0 [&_td]:px-5 [&_td]:py-3 [&_th]:bg-[var(--lb-surface-subtle)] [&_th]:px-5 [&_th]:py-2.5"
            >
              <thead className="border-b border-border text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                <tr>
                  <th scope="col">Parameter</th>
                  <th scope="col">Result</th>
                  <th scope="col">Unit</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Flag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {view.parameters.map(parameter => {
                  const value =
                    evaluation?.values[parameter.code] ??
                    (!dirty ? view.current?.evidence.values[parameter.code] : undefined);
                  const problem = evaluation?.errors[parameter.code];
                  const props = {
                    'data-result-input': true,
                    'data-missing': parameter.required && !values[parameter.code],
                    'aria-label': parameter.label,
                    'aria-invalid': !!problem,
                    disabled: !editable || pending,
                    value: values[parameter.code] ?? '',
                    className:
                      'lb-mono h-9 w-44 rounded-[8px] border border-border bg-background px-3 text-sm text-foreground focus:border-mint focus:outline-none focus:ring-2 focus:ring-mint/40 disabled:opacity-60',
                  };
                  return (
                    <tr key={parameter.code}>
                      <td className="text-sm font-medium text-foreground">
                        {parameter.label}
                        {parameter.required ? ' *' : ''}
                      </td>
                      <td>
                        {parameter.kind === 'CALCULATED' ? (
                          <output className="lb-mono text-sm font-medium text-foreground">
                            {value?.value ?? 'Pending'} <span className="text-xs text-muted-foreground">(calculated)</span>
                          </output>
                        ) : parameter.kind === 'QUALITATIVE' ? (
                          <select {...props} onChange={e => change(parameter.code, e.target.value)}>
                            <option value="">Select an option</option>
                            {parameter.options.map(option => (
                              <option key={option}>{option}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            {...props}
                            inputMode={parameter.kind === 'NUMERIC' ? 'decimal' : 'text'}
                            onChange={e => change(parameter.code, e.target.value)}
                          />
                        )}
                        {problem && (
                          <p role="alert" className="mt-1 text-xs text-destructive">
                            {fieldMessage(problem)}
                          </p>
                        )}
                      </td>
                      <td className="text-xs text-muted-foreground">{parameter.unit ?? '—'}</td>
                      <td className="lb-mono text-xs text-muted-foreground">
                        {value?.reference ?? (parameter.references.join(' / ') || '—')}
                      </td>
                      <td>
                        {value?.flag ? (
                          <Badge
                            tone={
                              value.flag === 'CRITICAL'
                                ? 'danger'
                                : value.flag === 'ABNORMAL'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {value.flag}
                          </Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          )}
        </div>

        {/* Clinical Observations Card */}
        <div className="rounded-[12px] border border-border bg-card p-4">
          <label className="grid gap-1.5 text-sm font-semibold text-foreground">
            <span>
              Clinical observations <span className="font-normal text-muted-foreground">(optional)</span>
            </span>
            <textarea
              className="min-h-20 w-full rounded-[8px] border border-border bg-background p-3 text-sm font-normal text-foreground focus:border-mint focus:outline-none focus:ring-2 focus:ring-mint/40 disabled:opacity-60"
              disabled={!editable || pending}
              maxLength={4000}
              value={observations}
              onChange={e => {
                setObservations(e.target.value);
                setDirty(true);
              }}
            />
          </label>
        </div>

        {Object.entries(evaluation?.errors ?? {})
          .filter(([code]) => code.startsWith('_'))
          .map(([code, detail]) => (
            <Alert tone="danger" role="alert" key={code}>
              {fieldMessage(detail)}
            </Alert>
          ))}

        {/* Action Footer matching 05-result-entry.png */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() =>
              void getJson(path + 'results', context)
                .then(value => {
                  setHistory(value as Revision[]);
                  setShowHistory(true);
                })
                .catch(error => {
                  if (accessFailure(error)) onAccessLost();
                  else setError(message(error));
                })
            }
          >
            Show revision history
          </Button>

          {editable && (
            <div className="flex flex-col items-end gap-1">
              <div className="flex flex-wrap gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  loading={pending}
                  disabled={pending || stale || (needsReview && !reviewed)}
                  onClick={() => void write(false)}
                >
                  Save draft
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  disabled={
                    pending ||
                    stale ||
                    dirty ||
                    view.current?.state !== 'DRAFT' ||
                    !view.task.submitAllowed ||
                    needsReview
                  }
                  onClick={() => void write(true)}
                >
                  <CheckCircleIcon size={14} />
                  Submit for verification
                </Button>
              </div>
              <span className="text-[11px] text-muted-foreground" role="status">
                {stale
                  ? 'Reload the latest revision before submitting.'
                  : needsReview
                    ? 'Confirm the changed specimen evidence and save draft first.'
                    : dirty
                      ? 'Save draft first — submission binds to a saved draft.'
                      : view.current?.state !== 'DRAFT'
                        ? 'Enter values and click Save draft to enable submission.'
                        : !view.task.submitAllowed
                          ? (blockerMessage(view.submissionBlocker) ??
                            'Complete specimen processing in Specimens before submitting.')
                          : 'Next step: Clinical review'}
              </span>
            </div>
          )}
        </div>
      </form>

      {showHistory && (
        <div className="space-y-2 rounded-[12px] border border-border bg-card p-4">
          <h4 className="text-sm font-semibold text-foreground">Revision history</h4>
          {history.length === 0 && <p className="text-xs text-muted-foreground">No saved revisions yet.</p>}
          {history.map(entry => (
            <details key={entry.revision} className="rounded-[8px] border border-border p-3 text-xs">
              <summary className="cursor-pointer font-medium text-foreground">
                {entry.state} revision {entry.revision} · {new Date(entry.recordedAt).toLocaleString()}
              </summary>
              <dl className="mt-2 space-y-1">
                {Object.entries(entry.evidence.values).map(([code, value]) => (
                  <div key={code} className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">
                      {view.parameters.find(parameter => parameter.code === code)?.label ?? code}
                    </dt>
                    <dd className="lb-mono text-foreground">
                      {value.value} · {value.flag}
                    </dd>
                  </div>
                ))}
              </dl>
              {entry.evidence.observations && (
                <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{entry.evidence.observations}</p>
              )}
            </details>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!confirmation}
        title={confirmation === 'submit' ? 'Submit saved result?' : 'Discard unsaved changes?'}
        description={
          confirmation === 'submit'
            ? view.task.patientName +
              ' · ' +
              view.task.patientNumber +
              ' · ' +
              view.task.testName +
              ' · Revision ' +
              openedRevision
            : 'Your saved result will remain available.'
        }
        confirmLabel={
          confirmation === 'submit'
            ? 'Submit for verification'
            : confirmation === 'reload'
              ? 'Discard and reload'
              : 'Discard changes'
        }
        onCancel={() => setConfirmation(undefined)}
        onConfirm={() => {
          const action = confirmation;
          setConfirmation(undefined);
          if (action === 'submit') void write(true, true);
          if (action === 'discard') back();
          if (action === 'reload') void refresh();
        }}
      />
    </section>
  );
}

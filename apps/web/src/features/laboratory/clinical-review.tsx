'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, ConfirmDialog, DataTable, EmptyState, Tabs } from '@/components/ui';
import { AlertTriangleIcon, FileTextIcon, SearchIcon } from '@/components/pilot/icons';
import type { Session } from '@/lib/api/session';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';
import type { Revision, View } from './manual-results';

type Action = 'VERIFY' | 'AUTHORIZE' | 'COMBINED' | 'RETURN' | 'AMEND' | 'COMMUNICATE' | 'ACKNOWLEDGE';
type Workflow = {
  id: string;
  branch_id: string | null;
  version: number;
  model: string;
  reason: string;
  allow_verified_return: boolean;
  synthetic_eligibility: boolean;
  critical_recipient: string | null;
  require_acknowledgment: boolean;
  recorded_at: string;
};
type Row = {
  item: string;
  patientName: string;
  patientNumber: string;
  order: string;
  testName: string;
  testCode: string;
  department: string;
  samples: string[];
  stage: string;
  urgent: boolean;
  critical: boolean;
  abnormal: boolean;
  revision: number;
  recordedAt: string;
  enteredBy: string;
  enteredById: string;
  dueAt: string | null;
};
type Decision = {
  id: string;
  result: string;
  action: Action;
  actor: string;
  recordedAt: string;
  reason: string | null;
  parameter: string | null;
  recipient: string | null;
  workflow: string;
};
type Workspace = {
  result: View;
  workflow: Workflow | null;
  history: Decision[];
  actions: Record<Action, string | null>;
  criticalActions: Record<string, Partial<Record<Action, string | null>>>;
  eligibility: { eligible: boolean; blockers: string[] } | null;
};
type Props = {
  context: string;
  canReview: boolean;
  canManageBranch: boolean;
  canManageDefault: boolean;
  close: () => void;
  onSessionUpdate: (session: Session) => void;
  onOpenReports?: (patientNumber: string) => void;
};

const actions: Record<Action, string> = {
  VERIFY: 'Verify',
  AUTHORIZE: 'Authorize',
  COMBINED: 'Verify and authorize',
  RETURN: 'Return for correction',
  AMEND: 'Request amendment',
  COMMUNICATE: 'Record synthetic communication',
  ACKNOWLEDGE: 'Record synthetic acknowledgment',
};
const stages: Record<string, string> = {
  PENDING_VERIFICATION: 'Awaiting verification',
  PENDING_AUTHORIZATION: 'Awaiting authorization',
  RETURNED: 'Returned',
  AUTHORIZED: 'Authorized',
};
const models: Record<string, string> = {
  COMBINED: 'Combined',
  STANDARD: 'Standard',
  INDEPENDENT: 'Independent',
  INHERIT: 'Inherit organization default',
};
const blocker = (code: string) =>
  ({
    CLINICAL_WORKFLOW_REQUIRED: 'No applicable synthetic workflow is configured.',
    CLINICAL_PERMISSION_REQUIRED: 'The required branch permission is missing.',
    CLINICAL_QUALIFICATION_REQUIRED: 'No active qualification covers this test, action and workflow.',
    CLINICAL_RESULT_CHANGED: 'The result revision changed. Open the current revision.',
    CLINICAL_WORKFLOW_CHANGED: 'The workflow changed. Review the current policy and qualification.',
    CLINICAL_SPECIMEN_CHANGED: 'Specimen readiness or the linked specimen changed.',
    CLINICAL_RESULT_CONFIGURATION_CHANGED:
      'The applicable configuration or patient demographics changed. Return for correction.',
    CLINICAL_RESULT_EVIDENCE_INVALID:
      'The saved values or calculation evidence could not be verified. Return for correction.',
    CLINICAL_RELEASE_POLICY_REQUIRED: 'Synthetic report eligibility is not configured.',
    CLINICAL_INDEPENDENCE_REQUIRED: 'Entry and review require independent verified people.',
    CLINICAL_INDEPENDENT_SIGNER_REQUIRED: 'An independent signatory must authorize.',
    CLINICAL_CRITICAL_EVIDENCE_REQUIRED: 'Record the required synthetic critical acknowledgment.',
    CLINICAL_CONFIGURATION_INVALID: 'Review workflow fields and organization safeguards.',
  } as Record<string, string>)[code] ?? code.replace(/^CLINICAL_/, '').replaceAll('_', ' ').toLowerCase();

const time = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const shortTime = (value: string) =>
  new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function initials(name?: string) {
  if (!name) return 'CR';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const accessLost = (error: unknown) =>
  error instanceof CommercialApiError &&
  (error.status === 401 ||
    (error.status === 403 && (!error.code || ['FORBIDDEN', 'CLINICAL_PERMISSION_REQUIRED'].includes(error.code))) ||
    (error.status === 409 && !error.code?.startsWith('CLINICAL_')));
const errorText = (error: unknown) =>
  error instanceof CommercialApiError && error.code
    ? blocker(error.code)
    : 'The request could not be completed. Check the current branch session and try again.';

export function ClinicalReview(props: Props) {
  const [settings, setSettings] = useState(!props.canReview);
  const [lost, setLost] = useState(false);
  if (lost)
    return (
      <section className="space-y-3 rounded-[12px] border border-border bg-card p-6">
        <Alert tone="danger" role="alert">
          Clinical review access changed. Refresh the session to continue.
        </Alert>
        <Button onClick={() => window.location.reload()}>Refresh session</Button>
      </section>
    );
  return (
    <section aria-label="Synthetic clinical review" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-2xl font-bold tracking-[-0.025em] text-foreground">Clinical review</h2>
          <Badge tone="mint">Demo</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={props.close}>
            Back to workspace
          </Button>
          {props.canReview && (props.canManageBranch || props.canManageDefault) && (
            <Button variant="secondary" size="sm" onClick={() => setSettings(!settings)}>
              {settings ? 'Review queue' : 'Workflow settings'}
            </Button>
          )}
        </div>
      </div>
      {settings ? (
        <ClinicalSettings {...props} onLost={() => setLost(true)} />
      ) : (
        <ReviewQueue {...props} onLost={() => setLost(true)} />
      )}
    </section>
  );
}

function ReviewQueue({ context, onSessionUpdate, onLost, onOpenReports }: Props & { onLost: () => void }) {
  const [stage, setStage] = useState('PENDING_VERIFICATION');
  const [searchText, setSearchText] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [previewItem, setPreviewItem] = useState<string>();
  const [selected, setSelected] = useState<Row>();
  const [position, setPosition] = useState(0);
  const focused = useRef<HTMLButtonElement | null>(null);

  const queryParams = new URLSearchParams();
  if (stage) queryParams.set('stage', stage);
  if (searchText.trim()) queryParams.set('q', searchText.trim());
  if (departmentId) queryParams.set('departmentId', departmentId);
  if (urgentOnly) queryParams.set('urgent', 'true');
  queryParams.set('page', String(page));

  const queue = useQuery({
    queryKey: ['clinical-queue', context, queryParams.toString()],
    retry: false,
    gcTime: 0,
    refetchInterval: 15000,
    queryFn: async ({ signal }) =>
      (await getJson('clinical-review/queue?' + queryParams.toString(), context, signal)) as Row[],
  });

  const departments = useQuery({
    queryKey: ['clinical-departments', context],
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (await getJson('clinical-review/departments', context, signal)) as { id: string; name: string }[],
  });

  const lost = accessLost(queue.error) || accessLost(departments.error);
  useEffect(() => {
    if (lost) onLost();
  }, [lost, onLost]);
  if (lost) return null;

  const rows = queue.data ?? [];
  const activePreview = rows.find(r => r.item === previewItem) ?? rows[0];
  const activePreviewIdx = activePreview ? rows.indexOf(activePreview) : 0;

  return (
    <>
      <div hidden={!!selected} className="space-y-4">
        {/* Primary Tabs matching 06-clinical-review.png */}
        <Tabs
          variant="underline"
          ariaLabel="Clinical review stage"
          value={stage || 'ALL'}
          onChange={val => {
            setStage(val === 'ALL' ? '' : val);
            setPage(0);
            setPreviewItem(undefined);
          }}
          items={[
            { id: 'PENDING_VERIFICATION', label: 'Awaiting verification' },
            { id: 'PENDING_AUTHORIZATION', label: 'Awaiting authorization' },
            { id: 'RETURNED', label: 'Returned' },
            { id: 'AUTHORIZED', label: 'Authorized' },
            { id: 'ALL', label: 'All' },
          ]}
        />

        {/* Compact Filter Bar */}
        <form
          className="flex flex-wrap items-end gap-2.5 rounded-[12px] border border-border bg-card p-3.5"
          onSubmit={event => {
            event.preventDefault();
            setPage(0);
            void queue.refetch();
          }}
        >
          <div className="min-w-[220px] flex-1">
            <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
              <span className="sr-only">Patient, test, order or barcode</span>
              <div className="flex h-9 items-center gap-2 rounded-[8px] border border-border bg-background px-2.5">
                <SearchIcon size={14} className="shrink-0 text-muted-foreground" />
                <input
                  value={searchText}
                  onChange={e => {
                    setSearchText(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Search patient, test or specimen"
                  maxLength={160}
                  className="w-full border-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>
            </label>
          </div>

          <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
            Department
            <select
              value={departmentId}
              onChange={e => {
                setDepartmentId(e.target.value);
                setPage(0);
              }}
              className="h-9 min-w-[130px] rounded-[8px] border border-border bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">All</option>
              {departments.data?.map(row => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[8px] border border-border bg-background px-3 text-xs text-foreground">
            <input
              type="checkbox"
              checked={urgentOnly}
              onChange={e => {
                setUrgentOnly(e.target.checked);
                setPage(0);
              }}
            />
            Urgent only
          </label>

          <Button type="submit" variant="secondary" size="sm" className="h-9">
            Find results
          </Button>
        </form>

        {queue.isPending && <p role="status" className="text-xs text-muted-foreground">Loading clinical review queue.</p>}
        {queue.error && <Alert tone="danger" role="alert">{errorText(queue.error)}</Alert>}
        {queue.isSuccess && !rows.length && (
          <EmptyState
            title="No matching results"
            description="Switch queue tabs or adjust filters to review other submitted results."
          />
        )}

        {/* Two-column Review Queue + Preview matching 06-clinical-review.png */}
        {rows.length > 0 && (
          <div className="grid gap-4 xl:grid-cols-[minmax(360px,1.05fr)_minmax(360px,1.15fr)] xl:items-start">
            <section
              aria-label="Review queue"
              className="min-w-0 space-y-3 rounded-[12px] border border-border bg-card p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-foreground">Review queue</h3>
                <Badge tone="neutral">
                  {rows.length} result{rows.length === 1 ? '' : 's'}
                </Badge>
              </div>

              <div className="divide-y divide-border overflow-hidden rounded-[10px] border border-border">
                {rows.map((row, index) => {
                  const isActive = activePreview?.item === row.item;
                  return (
                    <button
                      key={row.item}
                      type="button"
                      data-lb-control="true"
                      onClick={() => setPreviewItem(row.item)}
                      className={
                        isActive
                          ? 'flex w-full cursor-pointer items-center justify-between gap-3 bg-mint-soft/65 px-3.5 py-3 text-left dark:bg-mint-soft'
                          : 'flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-[var(--lb-hover-bg)]'
                      }
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint-soft text-[11px] font-bold text-foreground ring-1 ring-mint-border">
                          {initials(row.patientName)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {row.patientName}
                          </p>
                          <p className="lb-mono truncate text-[11px] text-muted-foreground">
                            {row.patientNumber} · {row.testName}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {row.urgent && <Badge tone="warning">Urgent</Badge>}
                            {row.critical ? (
                              <Badge tone="danger">Critical</Badge>
                            ) : (
                              row.abnormal && <Badge tone="warning">Abnormal</Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="lb-tabular shrink-0 text-[11px] text-muted-foreground">
                        {shortTime(row.recordedAt)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {(page > 0 || rows.length === 25) && (
                <div className="flex items-center justify-between pt-1 text-xs">
                  <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                    Previous page
                  </Button>
                  <span className="lb-mono text-muted-foreground">Page {page + 1}</span>
                  <Button variant="secondary" size="sm" disabled={rows.length < 25} onClick={() => setPage(page + 1)}>
                    Next page
                  </Button>
                </div>
              )}
            </section>

            {/* Right preview card matching 06-clinical-review.png */}
            {activePreview && (
              <section
                aria-label="Selected review summary"
                className="space-y-4 rounded-[12px] border border-border bg-card p-5"
              >
                <div className="flex items-start gap-3">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-mint-soft text-sm font-bold text-foreground ring-1 ring-mint-border">
                    {initials(activePreview.patientName)}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h3 className="truncate text-base font-semibold text-foreground">
                      {activePreview.patientName} ·{' '}
                      <span className="lb-mono">{activePreview.patientNumber}</span>
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {activePreview.testCode} · {activePreview.testName}
                      {activePreview.samples.length > 0 ? ` · ${activePreview.samples.join(', ')}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <Badge tone={activePreview.stage === 'AUTHORIZED' ? 'mint' : 'neutral'}>
                        {stages[activePreview.stage] ?? activePreview.stage}
                      </Badge>
                      <Badge tone="neutral">Revision {activePreview.revision}</Badge>
                      {activePreview.urgent && <Badge tone="warning">Urgent</Badge>}
                      {activePreview.critical && <Badge tone="danger">Critical</Badge>}
                      {!activePreview.critical && activePreview.abnormal && (
                        <Badge tone="warning">Abnormal</Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 divide-x divide-border rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] py-3 text-center text-xs">
                  <div className="px-2">
                    <p className="text-[11px] text-muted-foreground">Department</p>
                    <p className="mt-0.5 truncate font-semibold text-foreground">
                      {activePreview.department}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-[11px] text-muted-foreground">Entered by</p>
                    <p className="mt-0.5 truncate font-semibold text-foreground">
                      {activePreview.enteredBy}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-[11px] text-muted-foreground">Submitted</p>
                    <p className="lb-tabular mt-0.5 font-semibold text-foreground">
                      {shortTime(activePreview.recordedAt)}
                    </p>
                  </div>
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  className="w-full font-semibold"
                  aria-label={`Review ${activePreview.testCode}`}
                  onClick={event => {
                    focused.current = event.currentTarget;
                    setSelected(activePreview);
                    setPosition(activePreviewIdx);
                  }}
                >
                  <FileTextIcon size={16} />
                  Review results
                </Button>

                <div className="rounded-[10px] border border-mint-border bg-mint-soft/60 px-3.5 py-2.5 text-xs text-foreground dark:bg-mint-soft">
                  Open the submitted revision to review parameter values, reference ranges, flags,
                  and specimen history before recording your decision.
                </div>

                {activePreview.dueAt &&
                  activePreview.stage !== 'RETURNED' &&
                  Date.parse(activePreview.recordedAt) > Date.parse(activePreview.dueAt) && (
                    <Alert tone="warning" icon={<AlertTriangleIcon size={14} />}>
                      Result turnaround exceeded
                    </Alert>
                  )}
              </section>
            )}
          </div>
        )}
      </div>

      {selected && (
        <CaseReview
          key={selected.item}
          row={selected}
          context={context}
          onSessionUpdate={onSessionUpdate}
          onOpenReports={onOpenReports}
          onLost={onLost}
          back={() => {
            setSelected(undefined);
            void queue.refetch();
            requestAnimationFrame(() => focused.current?.focus());
          }}
          next={
            rows.findIndex((row, index) => index > position && row.item !== selected.item) >= 0
              ? () => {
                  const index = rows.findIndex(
                    (row, index) => index > position && row.item !== selected.item,
                  );
                  setSelected(rows[index]);
                  setPosition(index);
                }
              : undefined
          }
        />
      )}
    </>
  );
}

function CaseReview({
  row,
  context,
  onSessionUpdate,
  onLost,
  back,
  next,
  onOpenReports,
}: Pick<Props, 'context' | 'onSessionUpdate' | 'onOpenReports'> & {
  row: Row;
  onLost: () => void;
  back: () => void;
  next?: () => void;
}) {
  const path = 'order-items/' + row.item + '/';
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [confirmation, setConfirmation] = useState<{
    action: Action;
    resultId: string;
    workflowId: string;
    revision: number;
  }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const active = useRef(false);

  const detail = useQuery({
    queryKey: ['clinical-review', context, row.item],
    retry: false,
    gcTime: 0,
    refetchInterval: 15000,
    queryFn: async ({ signal }) => (await getJson(path + 'clinical-review', context, signal)) as Workspace,
  });

  const lost = accessLost(detail.error);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => {
    if (lost) onLost();
  }, [lost, onLost]);
  if (lost) return null;

  const workspace = detail.data;
  const current = workspace?.result.current;
  const previous = revisions.find(entry => entry.state === 'SUBMITTED' && entry.revision < (current?.revision ?? 0));

  async function decide(action: Action, parameterCode?: string) {
    if (active.current || !current || !workspace?.workflow) return;
    if (['RETURN', 'AMEND', 'COMMUNICATE'].includes(action) && !reason.trim()) {
      setError('Enter a reason before recording this decision.');
      return;
    }
    const input = {
      action,
      resultId: current.id,
      workflowId: workspace.workflow.id,
      reason: reason.trim() || undefined,
      parameterCode,
    };
    const fingerprint = JSON.stringify(input);
    if (attempt.current?.fingerprint !== fingerprint) {
      attempt.current = { fingerprint, key: crypto.randomUUID() };
    }
    active.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutateJson('POST', path + 'clinical-decisions', context, input, attempt.current.key);
      setReason('');
      setNotice(actions[action] + ' recorded for revision ' + current.revision + '.');
      void detail.refetch();
    } catch (failure) {
      if (failure instanceof CommercialApiError && failure.code === 'FRESH_MFA_REQUIRED') setFresh(true);
      else if (accessLost(failure)) onLost();
      else setError(errorText(failure));
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  function decisionButton(action: Action, blocked?: string | null, parameter?: string) {
    if (blocked === 'CLINICAL_ACTION_UNAVAILABLE' || blocked === 'CLINICAL_PERMISSION_REQUIRED') return null;
    return (
      <div key={action} className="space-y-1">
        <Button
          variant={action === 'AUTHORIZE' || action === 'COMBINED' ? 'primary' : 'secondary'}
          size="md"
          disabled={pending || !!blocked}
          onClick={() => {
            if (parameter) void decide(action, parameter);
            else if (current && workspace?.workflow) {
              setConfirmation({
                action,
                resultId: current.id,
                workflowId: workspace.workflow.id,
                revision: current.revision,
              });
            }
          }}
        >
          {actions[action]}
        </Button>
        {blocked && <p className="text-[11px] text-muted-foreground">{blocker(blocked)}</p>}
      </div>
    );
  }

  return (
    <section aria-label="Review result" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" disabled={pending} onClick={back}>
            Back to queue
          </Button>
          {next && (
            <Button variant="secondary" size="sm" disabled={pending} onClick={next}>
              Next result
            </Button>
          )}
        </div>
      </div>

      <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold text-foreground">
        {row.testCode} · {row.testName}
      </h3>
      {detail.error && <Alert tone="danger" role="alert">{errorText(detail.error)}</Alert>}
      {!workspace || !current ? (
        <p role="status" className="text-xs text-muted-foreground">Opening result.</p>
      ) : (
        <>
          <div className="space-y-2 rounded-[12px] border border-border bg-card p-4 text-sm md:sticky md:top-14 md:z-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                <strong>{workspace.result.task.patientName}</strong> ·{' '}
                <span className="lb-mono">{workspace.result.task.patientNumber}</span> ·{' '}
                {workspace.result.task.testName}
              </p>
              {workspace.result.task.clinicalState && (
                <Badge tone={workspace.eligibility?.eligible ? 'mint' : 'neutral'}>
                  {({
                    VERIFIED: 'Verified',
                    AUTHORIZED: 'Authorized',
                    RETURNED: 'Returned for correction',
                    AMENDMENT_REQUESTED: 'Amendment requested',
                    CORRECTIVE_DRAFT: 'Corrective draft',
                  } as Record<string, string>)[workspace.result.task.clinicalState] ??
                    workspace.result.task.clinicalState}
                </Badge>
              )}
            </div>
            {(typeof current.evidence.configuration?.birthDate === 'string' ||
              typeof current.evidence.configuration?.sex === 'string') && (
              <p className="text-xs text-muted-foreground">
                {[
                  typeof current.evidence.configuration?.birthDate === 'string'
                    ? 'Birth date ' + current.evidence.configuration.birthDate
                    : '',
                  typeof current.evidence.configuration?.sex === 'string'
                    ? 'Recorded sex ' + current.evidence.configuration.sex
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {row.department} · {row.urgent ? 'Urgent' : 'Routine'} · {current.state} revision{' '}
              {current.revision}
              {current.actor === row.enteredById && ' · ' + row.enteredBy} · {time(current.recordedAt)}
            </p>
            <p className="lb-mono text-xs text-muted-foreground">
              {workspace.result.specimens
                .map(s => [s.sampleNumber ?? 'Missing specimen', s.state ?? 'Unknown'].join(' · '))
                .join(' / ')}
            </p>
            <p className="text-xs text-muted-foreground">
              {workspace.workflow
                ? models[workspace.workflow.model] + ' · Workflow revision ' + workspace.workflow.version
                : 'No applicable synthetic workflow'}
            </p>
          </div>

          {/* Processing timeline using real V94 timestamps only (missing timestamps stay absent) */}
          {(() => {
            const firstSpec = workspace.result.specimens.find(
              s => s.collectedAt || s.receivedAt || s.processedAt,
            );
            const timelineSteps = [
              { label: 'Collected', at: firstSpec?.collectedAt ?? null },
              { label: 'Received', at: firstSpec?.receivedAt ?? null },
              { label: 'Processed', at: firstSpec?.processedAt ?? null },
              { label: 'Submitted', at: current.state === 'SUBMITTED' ? current.recordedAt : null },
            ];
            if (!timelineSteps.some(s => Boolean(s.at))) return null;
            return (
              <div
                aria-label="Processing timeline"
                className="rounded-[12px] border border-border bg-card px-5 py-3.5"
              >
                <p className="mb-3 text-xs font-semibold text-foreground">Processing timeline</p>
                <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {timelineSteps.map(step => (
                    <li key={step.label} className="space-y-1 text-center">
                      <div className="flex items-center justify-center">
                        <span
                          className={
                            step.at
                              ? 'flex size-6 items-center justify-center rounded-full bg-mint text-[11px] font-bold text-[#000000]'
                              : 'flex size-6 items-center justify-center rounded-full border border-border bg-[var(--lb-surface-subtle)] text-[11px] text-muted-foreground'
                          }
                        >
                          {step.at ? '✓' : '·'}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-foreground">{step.label}</p>
                      <p className="lb-tabular text-[11px] text-muted-foreground">
                        {step.at ? shortTime(step.at) : '—'}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })()}

          <div className="overflow-hidden rounded-[12px] border border-border bg-card">
            <DataTable
              ariaLabel="Submitted parameters"
              className="rounded-none border-0 [&_td]:px-4 [&_td]:py-3 [&_th]:bg-[var(--lb-surface-subtle)] [&_th]:px-4 [&_th]:py-2.5"
            >
              <thead className="border-b border-border text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                <tr>
                  {['Parameter', 'Result', 'Unit', 'Reference', 'Flag', 'Previous submitted value'].map(
                    label => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {workspace.result.parameters.map(parameter => {
                  const value = current.evidence.values[parameter.code];
                  const old = previous?.evidence.values[parameter.code];
                  const pinnedParameters = current.evidence.configuration?.definition?.parameters;
                  const formula =
                    value?.calculated && Array.isArray(pinnedParameters)
                      ? pinnedParameters.find(entry => entry?.code === parameter.code)?.formula
                      : undefined;
                  return (
                    <tr key={parameter.code}>
                      <td className="font-medium text-foreground">{parameter.label}</td>
                      <td className="lb-mono text-sm text-foreground">
                        {value?.value ?? '—'}
                        {value?.calculated ? ' · Calculated' : ''}
                        {typeof formula === 'string' && formula && (
                          <details className="mt-1 text-xs text-muted-foreground">
                            <summary className="cursor-pointer">Calculation evidence</summary>
                            <div>
                              Formula <code>{formula}</code>
                            </div>
                            {current.evidence.formulaGrammar && (
                              <div>Grammar {current.evidence.formulaGrammar}</div>
                            )}
                          </details>
                        )}
                      </td>
                      <td className="text-xs text-muted-foreground">{value?.unit ?? parameter.unit ?? '—'}</td>
                      <td className="lb-mono text-xs text-muted-foreground">{value?.reference ?? '—'}</td>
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
                      <td>{old && old.value !== value?.value ? <Badge tone="warning">{old.value}</Badge> : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </div>

          {current.evidence.observations && (
            <div className="rounded-[12px] border border-border bg-card p-4 text-sm">
              <p className="mb-1 text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                Clinical observations
              </p>
              <p className="whitespace-pre-wrap text-foreground">{current.evidence.observations}</p>
            </div>
          )}

          {workspace.result.correction && (
            <Alert tone="warning">Correction reason: {workspace.result.correction.reason}</Alert>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={workspace.eligibility?.eligible ? 'mint' : 'warning'}>
              {workspace.eligibility?.eligible ? 'Eligible for report release' : 'Report release blocked'}
            </Badge>
            {workspace.eligibility?.eligible && onOpenReports && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onOpenReports(workspace.result.task.patientNumber)}
              >
                Open report queue
              </Button>
            )}
          </div>
          {!!workspace.eligibility?.blockers.length && (
            <ul className="list-disc pl-5 text-xs text-muted-foreground">
              {workspace.eligibility.blockers.map(code => (
                <li key={code}>{blocker(code)}</li>
              ))}
            </ul>
          )}

          {notice && <Alert tone="success" role="status">{notice}</Alert>}
          {error && (
            <Alert tone="danger" role="alert">
              {error}{' '}
              <Button size="sm" variant="secondary" onClick={() => void detail.refetch()}>
                Reload current revision
              </Button>
            </Alert>
          )}
          {fresh && (
            <AccessReauthPrompt
              revision={context}
              onVerified={session => {
                onSessionUpdate(session);
                setFresh(false);
              }}
            />
          )}

          <div className="space-y-3 rounded-[12px] border border-border bg-card p-4">
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Decision reason
              <textarea
                value={reason}
                maxLength={500}
                onChange={event => setReason(event.target.value)}
                placeholder="Required for return, amendment, or critical communication"
                className="min-h-20 rounded-[8px] border border-border bg-background p-2.5 text-sm text-foreground"
              />
            </label>
            <div className="flex flex-wrap gap-2.5">
              {(['VERIFY', 'AUTHORIZE', 'COMBINED', 'RETURN', 'AMEND'] as const).map(action =>
                decisionButton(action, workspace.actions[action]),
              )}
            </div>
          </div>

          {Object.entries(workspace.criticalActions).map(([parameter, choices]) => (
            <fieldset
              key={parameter}
              className="space-y-2 rounded-[12px] border border-[var(--lb-danger-border)] bg-card p-4"
            >
              <legend className="px-1 text-sm font-semibold text-destructive">
                Critical parameter{' '}
                {workspace.result.parameters.find(entry => entry.code === parameter)?.label ?? parameter}
              </legend>
              {workspace.workflow?.critical_recipient && (
                <p className="text-xs text-muted-foreground">
                  Synthetic recipient: {workspace.workflow.critical_recipient}
                </p>
              )}
              <div className="flex flex-wrap gap-2.5">
                {(['COMMUNICATE', 'ACKNOWLEDGE'] as const).map(action =>
                  decisionButton(action, choices[action], parameter),
                )}
              </div>
            </fieldset>
          ))}

          <details className="rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-3 text-xs">
            <summary className="cursor-pointer font-medium text-foreground">Prior clinical decisions</summary>
            {workspace.history.length === 0 && <p className="mt-2 text-muted-foreground">No prior decisions.</p>}
            <ul className="mt-2 space-y-1">
              {workspace.history.map(entry => (
                <li key={entry.id}>
                  <strong>{actions[entry.action]}</strong> · {time(entry.recordedAt)}
                  {entry.result === current.id ? ' · Revision ' + current.revision : ' · Earlier revision'}
                  {entry.reason && ' · ' + entry.reason}
                  {entry.parameter &&
                    ' · ' +
                      (workspace.result.parameters.find(parameter => parameter.code === entry.parameter)?.label ??
                        entry.parameter)}
                  {entry.recipient && ' · ' + entry.recipient}
                </li>
              ))}
            </ul>
          </details>

          <div className="space-y-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void getJson(path + 'results', context)
                  .then(data => setRevisions(data as Revision[]))
                  .catch(failure => {
                    if (accessLost(failure)) onLost();
                    else setError(errorText(failure));
                  })
              }
            >
              Load previous result revisions
            </Button>
            {revisions.length > 0 && (
              <ul className="space-y-1 rounded-[10px] border border-border bg-card p-3 text-xs">
                {revisions.map(entry => (
                  <li key={entry.id}>
                    {entry.state} revision {entry.revision} · {time(entry.recordedAt)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={!!confirmation}
        title={confirmation ? actions[confirmation.action] + '?' : ''}
        description={
          row.patientName +
          ' · ' +
          row.patientNumber +
          ' · ' +
          row.testName +
          ' · Revision ' +
          confirmation?.revision
        }
        confirmLabel={confirmation ? actions[confirmation.action] : ''}
        onCancel={() => setConfirmation(undefined)}
        onConfirm={() => {
          const decision = confirmation;
          setConfirmation(undefined);
          if (!decision) return;
          if (current?.id !== decision.resultId || workspace?.workflow?.id !== decision.workflowId) {
            setError('The result or workflow changed. Review the latest revision before continuing.');
            return;
          }
          void decide(decision.action);
        }}
      />
    </section>
  );
}

function ClinicalSettings({
  context,
  canManageDefault,
  canManageBranch,
  onSessionUpdate,
  onLost,
}: Props & { onLost: () => void }) {
  const [organizationDefault, setDefault] = useState(!canManageBranch);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fresh, setFresh] = useState(false);
  const [pending, setPending] = useState(false);

  const query = useQuery({
    queryKey: ['clinical-settings', context],
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (await getJson('clinical-review/settings', context, signal)) as {
        effective: Workflow | null;
        history: Workflow[];
      },
  });

  const lost = accessLost(query.error);
  useEffect(() => {
    if (lost) onLost();
  }, [lost, onLost]);
  if (lost) return null;

  const current = query.data?.history.find(row =>
    organizationDefault ? row.branch_id === null : row.branch_id !== null,
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutateJson('PUT', 'clinical-review/settings', context, {
        organizationDefault,
        expectedVersion: current?.version ?? 0,
        model: data.get('model'),
        allowVerifiedReturn: data.has('return'),
        syntheticEligibility: data.has('eligibility'),
        criticalRecipient: String(data.get('recipient')),
        requireAcknowledgment: data.has('ack'),
        reason: data.get('reason'),
      });
      setNotice('Synthetic workflow revision saved.');
      void query.refetch();
    } catch (failure) {
      if (failure instanceof CommercialApiError && failure.code === 'FRESH_MFA_REQUIRED') setFresh(true);
      else if (accessLost(failure)) onLost();
      else setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-label="Clinical workflow settings"
      className="space-y-4 rounded-[12px] border border-border bg-card p-5"
    >
      <h3 className="text-base font-semibold text-foreground">Synthetic clinical workflow settings</h3>
      {query.error && <Alert tone="danger" role="alert">{errorText(query.error)}</Alert>}
      {query.data && (
        <>
          <p className="text-xs text-muted-foreground">
            {query.data.effective
              ? models[query.data.effective.model] +
                ' · ' +
                (query.data.effective.branch_id ? 'Branch override' : 'Organization default') +
                ' · Revision ' +
                query.data.effective.version
              : 'No applicable workflow configured.'}
          </p>
          <label className="grid max-w-xs gap-1 text-xs font-medium text-muted-foreground">
            Scope
            <select
              value={organizationDefault ? 'organization' : 'branch'}
              className="h-9 rounded-[8px] border border-border bg-background px-2.5 text-sm text-foreground"
              onChange={event => setDefault(event.target.value === 'organization')}
            >
              {canManageBranch && <option value="branch">Active branch</option>}
              {canManageDefault && <option value="organization">Organization default</option>}
            </select>
          </label>
          <form
            key={(current?.version ?? 0) + ':' + organizationDefault}
            onSubmit={save}
            className="flex max-w-md flex-col items-start gap-3"
          >
            <label className="grid w-full gap-1 text-xs font-medium text-muted-foreground">
              Review model
              <select
                name="model"
                required
                defaultValue={current?.model ?? ''}
                className="h-9 rounded-[8px] border border-border bg-background px-2.5 text-sm text-foreground"
              >
                <option value="" disabled>
                  Select a model
                </option>
                {Object.entries(models)
                  .filter(([model]) => !organizationDefault || model !== 'INHERIT')
                  .map(([model, label]) => (
                    <option key={model} value={model}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" name="return" defaultChecked={current?.allow_verified_return} />
              Allow verified return
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" name="eligibility" defaultChecked={current?.synthetic_eligibility} />
              Assess synthetic report eligibility
            </label>
            <label className="grid w-full gap-1 text-xs font-medium text-muted-foreground">
              Synthetic recipient
              <input
                name="recipient"
                maxLength={120}
                defaultValue={current?.critical_recipient ?? ''}
                className="h-9 rounded-[8px] border border-border bg-background px-2.5 text-sm text-foreground"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" name="ack" defaultChecked={current?.require_acknowledgment} />
              Require critical acknowledgment
            </label>
            <label className="grid w-full gap-1 text-xs font-medium text-muted-foreground">
              Change reason
              <input
                name="reason"
                required
                maxLength={500}
                className="h-9 rounded-[8px] border border-border bg-background px-2.5 text-sm text-foreground"
              />
            </label>
            <Button type="submit" variant="primary" size="md" disabled={pending}>
              Save workflow settings
            </Button>
          </form>
          <details className="rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-3 text-xs">
            <summary className="cursor-pointer font-medium text-foreground">
              Workflow revision history
            </summary>
            <ul className="mt-2 space-y-1">
              {query.data.history.map(row => (
                <li key={row.id}>
                  {row.branch_id ? 'Branch' : 'Organization'} · {models[row.model]} · Revision{' '}
                  {row.version} · {time(row.recorded_at)} · {row.reason}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {notice && <Alert tone="success" role="status">{notice}</Alert>}
      {error && <Alert tone="danger" role="alert">{error}</Alert>}
      {fresh && (
        <AccessReauthPrompt
          revision={context}
          onVerified={session => {
            onSessionUpdate(session);
            setFresh(false);
          }}
        />
      )}
    </section>
  );
}

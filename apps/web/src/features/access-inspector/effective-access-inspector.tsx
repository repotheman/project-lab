'use client';

import { useEffect, useId, useState } from 'react';
import {
  decisionKey,
  describeCheckStatus,
  describeOutcome,
  describeReasonCode,
  describeSourceKind,
  formatErrorSummary,
  formatServerTimestamp,
  isSourceRedacted,
  parseServerTimestamp,
  resolveInspectorViewState,
} from './presentation';
import type {
  EffectiveAccessDecision,
  EffectiveAccessInspectorProps,
  EffectiveBound,
  EffectiveOutcome,
  InspectorContextSummary,
  RequiredCheck,
  SourceReference,
} from './types';

const ACTION_BUTTON_CLASS =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:opacity-60';

const MAX_TIMEOUT_MS = 2_147_483_647;

function ContextHeader({
  heading,
  context,
  decision,
}: {
  heading: string;
  context?: InspectorContextSummary;
  decision: EffectiveAccessDecision | null;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-foreground">{heading}</h2>
        <p className="text-sm text-muted-foreground">
          Read-only server effective-access projection. Display only; authorization is enforced by the backend.
        </p>
      </div>
      {(context?.organizationName || context?.branchName || context?.subjectLabel || decision) && (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2 md:grid-cols-3">
          {context?.organizationName && (
            <div>
              <dt className="text-muted-foreground">Laboratory</dt>
              <dd className="font-semibold text-foreground">{context.organizationName}</dd>
            </div>
          )}
          {context?.branchName && (
            <div>
              <dt className="text-muted-foreground">Branch</dt>
              <dd className="font-semibold text-foreground">{context.branchName}</dd>
            </div>
          )}
          {context?.subjectLabel && (
            <div>
              <dt className="text-muted-foreground">Employee</dt>
              <dd className="font-semibold text-foreground">{context.subjectLabel}</dd>
            </div>
          )}
          {decision && (
            <>
              <div>
                <dt className="text-muted-foreground">Operation</dt>
                <dd className="font-mono font-semibold text-foreground">{decision.operation}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Target scope</dt>
                <dd className="font-semibold text-foreground">{decision.targetScope}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Authority version</dt>
                <dd className="font-semibold tabular-nums text-foreground">v{decision.authorityVersion}</dd>
              </div>
            </>
          )}
        </dl>
      )}
    </header>
  );
}

function OutcomeCard({
  title,
  subtitle,
  outcome,
}: {
  title: string;
  subtitle: string;
  outcome: EffectiveOutcome;
}) {
  const view = describeOutcome(outcome);
  return (
    <article className={`rounded-md border p-4 ${view.panelClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-semibold ${view.badgeClass}`}
        >
          <span aria-hidden="true">{view.icon}</span>
          <span>{view.label}</span>
          <span className="font-mono">({outcome})</span>
        </span>
      </div>
      <p className="mt-3 text-sm text-foreground">{view.summary}</p>
    </article>
  );
}

function ChecksAndReasonsSection({
  headingId,
  reasonCodes,
  requiredChecks,
}: {
  headingId: string;
  reasonCodes: ReadonlyArray<string>;
  requiredChecks: ReadonlyArray<RequiredCheck>;
}) {
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h3 id={headingId} className="text-base font-semibold text-foreground">
        Reason codes and required checks
      </h3>
      {reasonCodes.length === 0 && requiredChecks.length === 0 ? (
        <p className="text-sm text-muted-foreground">No additional reason codes or prerequisite checks reported.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-border bg-card p-3">
            <h4 className="text-sm font-semibold text-foreground">Reason codes</h4>
            {reasonCodes.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">None reported.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {reasonCodes.map((code, idx) => (
                  <li key={`${code}-${idx}`} className="rounded border border-border bg-background p-2">
                    <div className="font-mono text-xs font-semibold text-foreground">{code}</div>
                    <div className="mt-0.5 text-muted-foreground">{describeReasonCode(code)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-md border border-border bg-card p-3">
            <h4 className="text-sm font-semibold text-foreground">Required checks</h4>
            {requiredChecks.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">None reported.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {requiredChecks.map((check, idx) => {
                  const statusView = describeCheckStatus(check.status);
                  return (
                    <li key={`${check.code}-${idx}`} className="rounded border border-border bg-background p-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          {check.label?.trim() || check.code}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${statusView.toneClass}`}>
                          <span aria-hidden="true">{statusView.icon}</span>
                          <span>{statusView.label}</span>
                        </span>
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">{check.code}</div>
                      {check.detail && <p className="mt-1 text-xs text-foreground">{check.detail}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function BoundsSection({
  headingId,
  bounds,
}: {
  headingId: string;
  bounds: ReadonlyArray<EffectiveBound>;
}) {
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="text-base font-semibold text-foreground">
        Effective bounds
      </h3>
      {bounds.length === 0 ? (
        <p className="text-sm text-muted-foreground">No numeric, currency, or set bounds reported.</p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={headingId}
          className="overflow-x-auto rounded-md border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-background">
                <th scope="col" className="px-3 py-2 font-semibold text-foreground">Constraint</th>
                <th scope="col" className="px-3 py-2 font-semibold text-foreground">Effective bound</th>
                <th scope="col" className="px-3 py-2 font-semibold text-foreground">Source</th>
                <th scope="col" className="px-3 py-2 font-semibold text-foreground">Inherited from</th>
              </tr>
            </thead>
            <tbody>
              {bounds.map((bound, idx) => (
                <tr key={`${bound.key}-${idx}`} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2">
                    <div className="font-semibold text-foreground">{bound.label?.trim() || bound.key}</div>
                    {bound.label && <div className="font-mono text-xs text-muted-foreground">{bound.key}</div>}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-foreground">
                    {bound.value?.trim() ? (
                      <>
                        <span>{bound.value}</span>
                        {bound.unit ? <span className="ml-1 text-muted-foreground">{bound.unit}</span> : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground">Unavailable</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {bound.sourceKind ? describeSourceKind(bound.sourceKind) : 'Unavailable'}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {bound.inheritedFrom?.trim() || 'Not inherited'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SourcesSection({
  headingId,
  sources,
}: {
  headingId: string;
  sources: ReadonlyArray<SourceReference>;
}) {
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="text-base font-semibold text-foreground">
        Decision sources
      </h3>
      {sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">No contributing grants, restrictions, or policies reported.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {sources.map((src, idx) => {
            if (isSourceRedacted(src)) {
              return (
                <li key={`redacted-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-border bg-background px-2 py-0.5 text-xs font-semibold text-foreground">
                      Redacted source
                    </span>
                    <span className="text-muted-foreground">
                      Insufficient inspection scope to display source details.
                    </span>
                  </div>
                </li>
              );
            }
            return (
              <li
                key={src.id ?? `src-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-border bg-background px-2 py-0.5 text-xs font-semibold text-foreground">
                      {describeSourceKind(src.kind)}
                    </span>
                    <span className="font-semibold text-foreground">{src.label}</span>
                  </div>
                  {(src.scope || src.branchName) && (
                    <p className="text-xs text-muted-foreground">
                      Scope: {src.scope ?? 'Unspecified'}
                      {src.branchName ? ` · Branch: ${src.branchName}` : ''}
                    </p>
                  )}
                </div>
                {src.validUntil != null && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    Expires: {formatServerTimestamp(src.validUntil)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LoadingView() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-4">
      <p className="text-sm font-semibold text-foreground">Checking server effective-access decision…</p>
      <div className="grid gap-4 md:grid-cols-2" aria-hidden="true">
        <div className="h-28 rounded-md border border-border bg-background" />
        <div className="h-28 rounded-md border border-border bg-background" />
      </div>
      <div className="h-24 rounded-md border border-border bg-background" aria-hidden="true" />
    </div>
  );
}

export function EffectiveAccessInspector({
  decision,
  status,
  context,
  error,
  expectedAuthorityVersion,
  expectedPolicyRevision,
  onRefresh,
  heading = 'Effective access',
}: EffectiveAccessInspectorProps) {
  const baseId = useId();
  const checksHeadingId = `${baseId}-checks`;
  const boundsHeadingId = `${baseId}-bounds`;
  const sourcesHeadingId = `${baseId}-sources`;

  const currentDecisionKey = decisionKey(decision);
  const [expiredForKey, setExpiredForKey] = useState<string | null>(null);

  useEffect(() => {
    if (status !== 'ready' || !decision || !currentDecisionKey) return;
    const parsed = parseServerTimestamp(decision.validUntil);
    if (!parsed.valid || parsed.epochMs === null) return;

    const targetMs = parsed.epochMs;
    let timerId: number | undefined;

    const schedule = () => {
      const remaining = targetMs - Date.now();
      if (remaining <= 0) {
        setExpiredForKey(currentDecisionKey);
        return;
      }
      timerId = window.setTimeout(schedule, Math.min(remaining, MAX_TIMEOUT_MS));
    };

    schedule();
    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [status, decision, currentDecisionKey]);

  const effectiveNowMs =
    currentDecisionKey && expiredForKey === currentDecisionKey ? Number.MAX_SAFE_INTEGER : Date.now();

  const viewState = resolveInspectorViewState({
    status,
    decision,
    expectedAuthorityVersion,
    expectedPolicyRevision,
    nowMs: effectiveNowMs,
  });

  const activeDecision = viewState === 'ready' && decision ? decision : null;

  return (
    <section
      aria-label={heading}
      className="space-y-5 rounded-md border border-border bg-card p-5 text-foreground"
    >
      <ContextHeader heading={heading} context={context} decision={activeDecision} />

      {viewState === 'loading' && <LoadingView />}

      {viewState === 'error' && (
        <div role="alert" aria-live="assertive" className="space-y-3 rounded-md border border-destructive/40 bg-red-50 p-4">
          <p className="text-sm font-semibold text-destructive">
            <span aria-hidden="true">✕ </span>
            {formatErrorSummary(error)}
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Retry inspection
            </button>
          )}
        </div>
      )}

      {viewState === 'stale' && (
        <div role="alert" aria-live="assertive" className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-[#92400E]">
            <span aria-hidden="true">! </span>
            Unavailable — authority state or policy revision changed.
          </p>
          <p className="text-sm text-foreground">
            Previous effective-access details are hidden until a live server projection is loaded.
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Refresh decision
            </button>
          )}
        </div>
      )}

      {viewState === 'expired' && (
        <div role="alert" aria-live="assertive" className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-[#92400E]">
            <span aria-hidden="true">! </span>
            Unavailable — effective-access projection has expired.
          </p>
          <p className="text-sm text-foreground">
            Expired decisions are hidden and cannot be used as authorization. Refresh to request a live decision.
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Refresh decision
            </button>
          )}
        </div>
      )}

      {viewState === 'unavailable' && (
        <div role="alert" aria-live="assertive" className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-[#92400E]">
            <span aria-hidden="true">! </span>
            Unavailable — decision data is incomplete or invalid.
          </p>
          <p className="text-sm text-foreground">
            Missing or malformed server projection data is treated as unavailable, never as approval.
          </p>
          {onRefresh && (
            <button type="button" className={ACTION_BUTTON_CLASS} onClick={onRefresh}>
              Refresh decision
            </button>
          )}
        </div>
      )}

      {viewState === 'idle' && (
        <div role="status" aria-live="polite" className="rounded-md border border-border bg-background p-4 text-sm text-muted-foreground">
          No effective-access decision loaded. Select an employee, branch (when applicable), and operation to inspect
          live server authorization. Missing data is never treated as approval.
        </div>
      )}

      {activeDecision && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <OutcomeCard
              title="Can perform"
              subtitle="Operational exercise authority for the selected target and scope"
              outcome={activeDecision.exercise}
            />
            <OutcomeCard
              title="Can assign"
              subtitle="Administrative delegation authority (never implies exercise rights)"
              outcome={activeDecision.assignment}
            />
          </div>

          <dl className="grid gap-3 rounded-md border border-border bg-background p-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Decision expiry (validUntil)</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {formatServerTimestamp(activeDecision.validUntil)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Policy revision</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {activeDecision.policyRevision != null && String(activeDecision.policyRevision).trim() !== ''
                  ? String(activeDecision.policyRevision)
                  : 'Unavailable / Not applicable'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Authority version</dt>
              <dd className="font-semibold tabular-nums text-foreground">v{activeDecision.authorityVersion}</dd>
            </div>
          </dl>

          <ChecksAndReasonsSection
            headingId={checksHeadingId}
            reasonCodes={activeDecision.reasonCodes}
            requiredChecks={activeDecision.requiredChecks}
          />

          <BoundsSection headingId={boundsHeadingId} bounds={activeDecision.effectiveBounds} />

          <SourcesSection headingId={sourcesHeadingId} sources={activeDecision.sourceRefs} />
        </div>
      )}
    </section>
  );
}

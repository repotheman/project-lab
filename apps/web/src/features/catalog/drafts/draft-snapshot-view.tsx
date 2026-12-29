import type { ClinicalDraftRecord, DraftDepartmentOption } from './types';

function formatBoundary(value: string | null, inclusive: boolean | null, side: 'lower' | 'upper'): string {
  if (value === null) return 'Not specified';
  if (inclusive === true) return side === 'lower' ? `≥ ${value} (inclusive)` : `≤ ${value} (inclusive)`;
  if (inclusive === false) return side === 'lower' ? `> ${value} (exclusive)` : `< ${value} (exclusive)`;
  return `${value} (inclusion unspecified)`;
}

export function formatUtcTimestamp(raw: string): string {
  const epoch = Date.parse(raw);
  if (!Number.isFinite(epoch)) return 'Unavailable';
  return new Date(epoch).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

// Compare saved structure only. Decimal strings and array order are significant.
function changesSince(previous: ClinicalDraftRecord, current: ClinicalDraftRecord) {
  const before = previous.definition;
  const after = current.definition;
  const changes: string[] = [];
  if (before.name !== after.name) changes.push('Test name changed');
  if (before.department !== after.department) changes.push('Department changed');
  if (before.shortName !== after.shortName) changes.push('Short name changed');
  if (before.reportLabel !== after.reportLabel) changes.push('Report label changed');
  if (JSON.stringify(before.timing) !== JSON.stringify(after.timing)) changes.push('Turnaround target changed');
  if (before.turnaroundReviewNote !== after.turnaroundReviewNote) changes.push('Turnaround note changed');
  if (JSON.stringify(before.specimens) !== JSON.stringify(after.specimens)) changes.push('Specimens or instructions changed');

  const prior = new Map(before.parameters.map(p => [p.code, p]));
  const next = new Set(after.parameters.map(p => p.code));
  for (const code of prior.keys()) if (!next.has(code)) changes.push(`Removed parameter ${code}`);
  for (const p of after.parameters) {
    const old = prior.get(p.code);
    if (!old) {
      changes.push(`Added parameter ${p.code}`);
      continue;
    }
    const fields = [];
    if (p.label !== old.label) fields.push('label');
    if ((p.shortName ?? null) !== (old.shortName ?? null)) fields.push('short name');
    if ((p.reportLabel ?? null) !== (old.reportLabel ?? null)) fields.push('report display name');
    if ((p.decimalPlaces ?? null) !== (old.decimalPlaces ?? null)) fields.push('display precision');
    if ((p.required ?? true) !== (old.required ?? true)) fields.push('required for submission');
    if ((p.sourceRevision ?? null) !== (old.sourceRevision ?? null)) fields.push('reusable parameter revision');
    if (p.kind !== old.kind) fields.push('result type');
    if (JSON.stringify(p.unit) !== JSON.stringify(old.unit)) fields.push('unit');
    if (p.formula !== old.formula) fields.push('formula');
    if (JSON.stringify(p.options) !== JSON.stringify(old.options)) fields.push('options');
    if (JSON.stringify(p.ranges) !== JSON.stringify(old.ranges)) fields.push('ranges or review notes');
    if (fields.length) changes.push(`${p.code} changed ${fields.join(', ')}`);
  }
  const retained = [...prior.keys()].filter(code => next.has(code));
  if ([...next].filter(code => prior.has(code)).some((code, index) => code !== retained[index])) {
    changes.push('Parameter order changed');
  }
  return changes;
}

export function DraftSnapshotView({
  record,
  previous,
  departments,
  onClose,
  onCopy,
  onAdoptLatest,
  copyDisabled = false,
}: {
  record: ClinicalDraftRecord;
  previous?: ClinicalDraftRecord;
  departments: ReadonlyArray<DraftDepartmentOption>;
  onClose: () => void;
  onCopy?: () => void;
  onAdoptLatest?: () => void;
  copyDisabled?: boolean;
}) {
  const pins = record.pinSummary;
  const hasOutdatedPin = Boolean(pins && (
    pins.parameters.some(p => p.hasNewerRevision) ||
    pins.references.some(p => p.hasNewerRevision) ||
    pins.specimens.some(p => p.hasNewerRevision) ||
    pins.containers.some(p => p.hasNewerRevision)
  ));
  const paramPinFor = (code: string) => pins?.parameters.find(p => p.key === code);
  const refPinFor = (code: string) => pins?.references.find(p => p.key === code);
  const specPinFor = (idx: number) => pins?.specimens.find(p => p.key === String(idx));
  const contPinFor = (idx: number) => pins?.containers.find(p => p.key === String(idx));
  const changes = previous && previous.testId === record.testId && previous.revision === record.revision - 1
    ? changesSince(previous, record)
    : null;
  const departmentLabel =
    departments.find(d => d.id === record.definition.department)?.name ?? record.definition.department;

  return (
    <article
      aria-label={`Immutable draft revision ${record.revision}`}
      className="space-y-4 rounded-md border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-base font-semibold text-foreground">
              Revision #{record.revision} (immutable snapshot)
            </h4>
            <span className="inline-flex items-center gap-1 rounded border border-amber-700/40 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-[#92400E]">
              <span aria-hidden="true">!</span>
              <span>Draft — unavailable for clinical use</span>
            </span>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            Created {formatUtcTimestamp(record.createdAt)} · Reason: {record.reason}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onCopy && (
            <button
              type="button"
              disabled={copyDisabled}
              onClick={onCopy}
              className="cursor-pointer rounded-md border border-primary/50 bg-background px-3 py-1.5 text-xs font-semibold text-primary hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              Copy into new draft
            </button>
          )}
          {onAdoptLatest && hasOutdatedPin && (
            <button
              type="button"
              disabled={copyDisabled}
              onClick={onAdoptLatest}
              className="cursor-pointer rounded-md border border-amber-700/60 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-[#92400E] hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Adopt latest reusable revisions in new draft
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Close snapshot
          </button>
        </div>
      </div>

      {record.revision > 1 && (
        <section className="rounded-md border border-border p-3 text-sm">
          <h5 className="font-semibold">Changes since revision #{record.revision - 1}</h5>
          {changes === null ? (
            <p>The previous revision is outside the loaded history. Comparison unavailable.</p>
          ) : changes.length ? (
            <ul className="list-disc pl-5">{changes.map(change => <li key={change}>{change}</li>)}</ul>
          ) : <p>No configuration changes.</p>}
        </section>
      )}
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Proposed test name</dt>
          <dd className="font-semibold text-foreground">{record.definition.name}</dd>
          {record.definition.shortName && <><dt>Short name</dt><dd>{record.definition.shortName}</dd></>}
          {record.definition.reportLabel && <><dt>Report label</dt><dd>{record.definition.reportLabel}</dd></>}
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Proposed department</dt>
          <dd className="font-semibold text-foreground">{departmentLabel}</dd>
        </div>
      </dl>

      <section className="space-y-2">
        <h5 className="text-sm font-semibold text-foreground">
          Parameters ({record.definition.parameters.length})
        </h5>
        {record.definition.parameters.length === 0 ? (
          <p className="text-sm text-muted-foreground">No parameters proposed in this revision.</p>
        ) : (
          <ol className="space-y-3">
            {record.definition.parameters.map((param, idx) => (
              <li key={`${param.code}-${idx}`} className="rounded border border-border bg-background p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-foreground">{param.code}</span>
                    <span className="mx-2 text-muted-foreground">·</span>
                    <span className="font-semibold text-foreground">{param.label}</span>
                  </div>
                  <span className="rounded border border-border bg-card px-2 py-0.5 text-xs font-semibold text-foreground">
                    {param.kind}
                  </span>
                </div>
                {param.unit && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Unit: <span className="font-semibold text-foreground">{param.unit.label}</span> ({param.unit.code})
                  </p>
                )}
                {param.formula && <p>Draft formula <code>{param.formula}</code></p>}
                {param.sourceRevision && (
                  <p className="text-xs text-muted-foreground">
                    Pinned reusable parameter
                    {(() => {
                      const p = paramPinFor(param.code);
                      return p ? ` · ${p.code} revision #${p.pinnedRevision}${p.hasNewerRevision ? ` (newer #${p.latestRevision} available)` : ' (current)'}` : '';
                    })()}
                  </p>
                )}
                {param.referenceSourceRevision && (
                  <p className="text-xs text-muted-foreground">
                    Pinned reference configuration
                    {(() => {
                      const r = refPinFor(param.code);
                      return r ? ` · ${r.code} revision #${r.pinnedRevision}${r.hasNewerRevision ? ` (newer #${r.latestRevision} available)` : ' (current)'}` : '';
                    })()}
                  </p>
                )}
                {param.shortName && <p>Short name {param.shortName}</p>}
                {param.reportLabel && <p>Report display name {param.reportLabel}</p>}
                {param.decimalPlaces != null && <p>Decimal display precision {param.decimalPlaces}</p>}
                {param.required === false && <p>Optional for result submission</p>}
                {param.options.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Qualitative options: <span className="text-foreground">{param.options.join(', ')}</span>
                  </p>
                )}
                {param.ranges.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    <p className="text-xs font-semibold text-muted-foreground">Proposed ranges (not evaluated)</p>
                    <ul className="space-y-1 text-xs">
                      {param.ranges.map((range, rIdx) => (
                        <li key={rIdx} className="rounded border border-border bg-card p-2">
                          <div className="font-semibold text-foreground">{range.criteria}</div>
                          <div className="text-muted-foreground">Display: {range.display}</div>
                          {(range.lower !== null || range.upper !== null) && (
                            <div className="mt-0.5 tabular-nums text-foreground">
                              Lower: {formatBoundary(range.lower, range.includeLower, 'lower')} · Upper:{' '}
                              {formatBoundary(range.upper, range.includeUpper, 'upper')}
                            </div>
                          )}
                          {range.purpose && <p>Purpose {range.purpose}</p>}
                          {range.qualitativeValue && <p>Qualitative value {range.qualitativeValue}</p>}
                          {range.applicability && <p>
                            Sex criterion {range.applicability.sex ?? 'unspecified'} · Ages {range.applicability.minAge ?? '—'} to {range.applicability.maxAge ?? '—'} {range.applicability.ageUnit}
                          </p>}
                          {range.criticalReviewNote && (
                            <div className="mt-0.5 text-muted-foreground">
                              Critical review note: {range.criticalReviewNote}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-2">
        <h5 className="text-sm font-semibold text-foreground">
          Specimen metadata ({record.definition.specimens.length})
        </h5>
        {record.definition.specimens.length === 0 ? (
          <p className="text-sm text-muted-foreground">No specimen metadata recorded.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {record.definition.specimens.map((spec, idx) => (
              <li key={idx} className="rounded border border-border bg-background p-2">
                <div className="font-semibold text-foreground">{spec.material}</div>
                {spec.sourceRevision && (
                  <p className="text-xs text-muted-foreground">
                    Pinned reusable specimen
                    {(() => {
                      const sp = specPinFor(idx);
                      return sp ? ` · ${sp.code} revision #${sp.pinnedRevision}${sp.hasNewerRevision ? ` (newer #${sp.latestRevision} available)` : ' (current)'}` : '';
                    })()}
                  </p>
                )}
                {spec.containerSourceRevision && (
                  <p className="text-xs text-muted-foreground">
                    Pinned reusable container
                    {(() => {
                      const ct = contPinFor(idx);
                      return ct ? ` · ${ct.code} revision #${ct.pinnedRevision}${ct.hasNewerRevision ? ` (newer #${ct.latestRevision} available)` : ' (current)'}` : '';
                    })()}
                  </p>
                )}
                {spec.container && <p>Container {spec.container}</p>}
                {spec.quantity && <p>Collect {spec.quantity} {spec.quantityUnit}</p>}
                {spec.handling && <p>Handling {spec.handling}</p>}
                {spec.instructions && (
                  <p className="text-xs text-muted-foreground">{spec.instructions}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="text-sm">
        <span className="text-xs text-muted-foreground">Turnaround review note</span>
        <p className="text-foreground">
          {record.definition.timing && <span className="block">
            {record.definition.timing.startEvent} → {record.definition.timing.endEvent} · {' '}
            {record.definition.timing.hours ? `${record.definition.timing.hours} hours` : `${record.definition.timing.minutes} minutes`}
          </span>}
          {record.definition.turnaroundReviewNote ?? 'None recorded.'}
        </p>
      </div>
    </article>
  );
}

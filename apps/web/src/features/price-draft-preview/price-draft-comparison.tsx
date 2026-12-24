import {
  buildPriceComparison,
  describePresence,
  formatExactAmountDisplay,
  formatPreviewTimestamp,
} from './presentation';
import type { PriceDraftComparisonProps, PriceDraftRevisionDto } from './types';

function RevisionSummaryCard({
  title,
  revision,
  branchLabels,
  scopeValid,
  duplicateRefs,
}: {
  title: string;
  revision: PriceDraftRevisionDto | null | undefined;
  branchLabels?: Readonly<Record<string, string>>;
  scopeValid: boolean;
  duplicateRefs: string[];
}) {
  if (!revision) {
    return (
      <article className="space-y-2 rounded-md border border-border bg-background p-4">
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        <p className="text-sm text-muted-foreground">No proposed draft revision supplied for this scope.</p>
      </article>
    );
  }

  const branchLabel =
    revision.branchId === null
      ? 'Organization (branchId: null)'
      : branchLabels?.[revision.branchId]
        ? `${branchLabels[revision.branchId]} (${revision.branchId})`
        : revision.branchId;

  return (
    <article
      className={`space-y-3 rounded-md border p-4 ${
        scopeValid ? 'border-border bg-card' : 'border-destructive/50 bg-red-50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        <span className="rounded border border-border bg-background px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
          Revision #{revision.revision}
        </span>
      </div>

      {revision.proposal.scope && <p>{revision.proposal.scope.category} · {revision.proposal.scope.categoryId}</p>}
      {revision.proposal.packages?.map(item=><p key={item.packageRevision}>
        Package {item.packageRevision} · {item.amount} {revision.proposal.currency}
      </p>)}
      {!scopeValid && (
        <p role="alert" className="text-xs font-semibold text-destructive">
          ✕ Scope mismatch: this slot expects{' '}
          {title.toLowerCase().includes('organization') ? 'branchId = null' : 'a non-null branchId'}.
        </p>
      )}
      {duplicateRefs.length > 0 && (
        <p role="alert" className="text-xs font-semibold text-destructive">
          ✕ Duplicate definition revision reference(s) detected: {duplicateRefs.join(', ')}.
        </p>
      )}

      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Scope / Branch</dt>
          <dd className="break-all font-semibold text-foreground">{branchLabel}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Currency code</dt>
          <dd className="font-mono font-semibold text-foreground">{revision.proposal.currency}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Effective from</dt>
          <dd className="tabular-nums font-semibold text-foreground">
            {formatPreviewTimestamp(revision.proposal.effectiveFrom)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Effective until</dt>
          <dd className="tabular-nums font-semibold text-foreground">
            {formatPreviewTimestamp(revision.proposal.effectiveUntil)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">List ID</dt>
          <dd className="break-all font-mono text-foreground">{revision.listId}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Recorded at</dt>
          <dd className="tabular-nums text-foreground">{formatPreviewTimestamp(revision.createdAt)}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Draft reason</dt>
          <dd className="text-foreground">{revision.reason}</dd>
        </div>
      </dl>
    </article>
  );
}

/**
 * Isolated read-only, props-only comparison component for private price draft DTOs.
 * Performs ZERO network calls, ZERO rounding, ZERO tax/discount math, ZERO currency conversion,
 * and NEVER resolves a winning operational price.
 */
export function PriceDraftComparison({
  organizationRevision,
  branchRevision,
  definitionLabels,
  branchLabels,
  heading = 'Synthetic price draft comparison',
}: PriceDraftComparisonProps) {
  const comparison = buildPriceComparison(organizationRevision, branchRevision);
  const hasAnyRevision = Boolean(organizationRevision || branchRevision);

  return (
    <section
      aria-label={heading}
      className="space-y-5 rounded-md border border-border bg-card p-5 text-foreground"
    >
      <header className="space-y-3 border-b border-border pb-4">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-foreground">{heading}</h2>
          <p className="text-sm text-muted-foreground">
            Read-only structural side-by-side comparison of proposed organization and branch draft revisions.
          </p>
        </div>
        <div
          role="note"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-sm text-[#92400E]"
        >
          <p className="font-semibold">
            <span aria-hidden="true">! </span>
            Synthetic draft preview — not an approved or active price list
          </p>
          <p className="mt-0.5 text-xs text-foreground">
            No winning price is resolved. No taxes, rounding, discounts, or currency conversions are applied.
          </p>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <RevisionSummaryCard
          title="Organization proposal"
          revision={organizationRevision}
          branchLabels={branchLabels}
          scopeValid={comparison.organizationScopeValid}
          duplicateRefs={comparison.organizationDuplicateRefs}
        />
        <RevisionSummaryCard
          title="Branch proposal"
          revision={branchRevision}
          branchLabels={branchLabels}
          scopeValid={comparison.branchScopeValid}
          duplicateRefs={comparison.branchDuplicateRefs}
        />
      </div>

      {comparison.currencyDiffers && (
        <p
          role="alert"
          className="rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-sm font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">! </span>
          Currency codes differ ({organizationRevision?.proposal.currency} vs{' '}
          {branchRevision?.proposal.currency}). Values are displayed verbatim without conversion.
        </p>
      )}

      {comparison.effectivePeriodDiffers && (
        <p
          role="note"
          className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
        >
          <span aria-hidden="true">ℹ </span>
          Proposed effective periods differ between the organization and branch revisions.
        </p>
      )}

      {!hasAnyRevision ? (
        <p
          role="status"
          className="rounded-md border border-border bg-background p-4 text-sm text-muted-foreground"
        >
          No synthetic price draft revisions supplied. Pass organizationRevision and/or branchRevision props to compare entries.
        </p>
      ) : comparison.rows.length === 0 ? (
        <p
          role="status"
          className="rounded-md border border-border bg-background p-4 text-sm text-muted-foreground"
        >
          Supplied draft revision(s) contain zero entry rows.
        </p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Draft entry comparison table"
          className="overflow-x-auto rounded-md border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-background">
                <th scope="col" className="px-3 py-2 font-semibold text-foreground">
                  Definition revision reference
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold text-foreground">
                  Organization amount
                  {organizationRevision ? (
                    <span className="ml-1 font-mono text-xs text-muted-foreground">
                      ({organizationRevision.proposal.currency})
                    </span>
                  ) : null}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold text-foreground">
                  Branch amount
                  {branchRevision ? (
                    <span className="ml-1 font-mono text-xs text-muted-foreground">
                      ({branchRevision.proposal.currency})
                    </span>
                  ) : null}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold text-foreground">
                  Presence
                </th>
              </tr>
            </thead>
            <tbody>
              {comparison.rows.map(row => {
                const badge = describePresence(row.presence);
                const label = definitionLabels?.[row.definitionRevision];
                return (
                  <tr key={row.definitionRevision} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2.5 align-top">
                      <div className="break-all font-mono text-xs font-semibold text-foreground">
                        {row.definitionRevision}
                      </div>
                      {label && <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top font-mono tabular-nums text-foreground">
                      {formatExactAmountDisplay(row.organizationAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top font-mono tabular-nums text-foreground">
                      {formatExactAmountDisplay(row.branchAmount)}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold ${badge.badgeClass}`}
                      >
                        <span aria-hidden="true">{badge.icon}</span>
                        <span>{badge.label}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

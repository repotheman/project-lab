import type { PriceDraftRevisionDto } from './types';

const PLAIN_DECIMAL_REGEX = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export type EntryPresence = 'BOTH_PRESENT' | 'ORGANIZATION_ONLY' | 'BRANCH_ONLY';

export interface PriceComparisonRow {
  definitionRevision: string;
  organizationAmount: string | null;
  branchAmount: string | null;
  presence: EntryPresence;
}

export interface PriceComparisonSummary {
  rows: PriceComparisonRow[];
  currencyDiffers: boolean;
  effectivePeriodDiffers: boolean;
  organizationScopeValid: boolean;
  branchScopeValid: boolean;
  organizationDuplicateRefs: string[];
  branchDuplicateRefs: string[];
}

export function formatExactAmountDisplay(raw: string | null): string {
  if (raw === null) return 'Not proposed';
  const trimmed = raw.trim();
  if (!PLAIN_DECIMAL_REGEX.test(trimmed)) return 'Invalid decimal';
  return trimmed;
}

export function formatPreviewTimestamp(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return 'Open-ended';
  const epoch = Date.parse(raw);
  if (!Number.isFinite(epoch)) return 'Unavailable';
  return new Date(epoch).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export function describePresence(presence: EntryPresence): {
  label: string;
  icon: string;
  badgeClass: string;
} {
  switch (presence) {
    case 'BOTH_PRESENT':
      return {
        label: 'In both drafts',
        icon: '⇄',
        badgeClass: 'border-primary/40 bg-sky-50 text-primary',
      };
    case 'ORGANIZATION_ONLY':
      return {
        label: 'Organization only',
        icon: '○',
        badgeClass: 'border-border bg-background text-foreground',
      };
    case 'BRANCH_ONLY':
      return {
        label: 'Branch only',
        icon: '◆',
        badgeClass: 'border-amber-700/40 bg-amber-50 text-[#92400E]',
      };
  }
}

function indexEntries(revision: PriceDraftRevisionDto | null | undefined): {
  map: Map<string, string>;
  duplicates: string[];
} {
  const map = new Map<string, string>();
  const duplicates: string[] = [];
  if (!revision) return { map, duplicates };
  for (const entry of revision.proposal.entries) {
    if (map.has(entry.definitionRevision)) {
      duplicates.push(entry.definitionRevision);
    } else {
      map.set(entry.definitionRevision, entry.amount);
    }
  }
  return { map, duplicates };
}

/**
 * Pure structural comparison between proposed organization and branch draft revisions.
 * Never resolves a winning price, tax, discount, rounding rule, or currency conversion.
 */
export function buildPriceComparison(
  organizationRevision: PriceDraftRevisionDto | null | undefined,
  branchRevision: PriceDraftRevisionDto | null | undefined,
): PriceComparisonSummary {
  const orgIndexed = indexEntries(organizationRevision);
  const branchIndexed = indexEntries(branchRevision);

  const allRefs = Array.from(
    new Set([...orgIndexed.map.keys(), ...branchIndexed.map.keys()]),
  ).sort();

  const rows: PriceComparisonRow[] = allRefs.map(definitionRevision => {
    const orgAmt = orgIndexed.map.get(definitionRevision) ?? null;
    const branchAmt = branchIndexed.map.get(definitionRevision) ?? null;
    const presence: EntryPresence =
      orgAmt !== null && branchAmt !== null
        ? 'BOTH_PRESENT'
        : orgAmt !== null
          ? 'ORGANIZATION_ONLY'
          : 'BRANCH_ONLY';
    return {
      definitionRevision,
      organizationAmount: orgAmt,
      branchAmount: branchAmt,
      presence,
    };
  });

  const bothPresent = Boolean(organizationRevision && branchRevision);
  const currencyDiffers =
    bothPresent &&
    organizationRevision!.proposal.currency.trim() !==
      branchRevision!.proposal.currency.trim();
  const effectivePeriodDiffers =
    bothPresent &&
    (organizationRevision!.proposal.effectiveFrom !== branchRevision!.proposal.effectiveFrom ||
      organizationRevision!.proposal.effectiveUntil !== branchRevision!.proposal.effectiveUntil);

  return {
    rows,
    currencyDiffers,
    effectivePeriodDiffers,
    organizationScopeValid: !organizationRevision || organizationRevision.branchId === null,
    branchScopeValid: !branchRevision || branchRevision.branchId !== null,
    organizationDuplicateRefs: orgIndexed.duplicates,
    branchDuplicateRefs: branchIndexed.duplicates,
  };
}

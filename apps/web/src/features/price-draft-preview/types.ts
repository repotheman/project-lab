/**
 * Read-only TypeScript mirror of the private staging DTOs:
 * - backend/src/main/java/com/labbuddy/catalog/dto/DraftData.java (PriceList, Entry)
 * - backend/src/main/java/com/labbuddy/catalog/dto/response/PriceDraftResponse.java
 *
 * Synthetic draft comparison only. Never resolves a winning price, tax, discount,
 * rounding rule, or currency conversion.
 */

export interface PriceDraftEntryDto {
  /** Exact clinical definition revision UUID referenced by this proposed entry. */
  definitionRevision: string;
  /** Exact plain decimal amount string; never converted to floating point. */
  amount: string;
}

export interface PriceDraftListDto {
  scope?: {
    category: 'CUSTOMER' | 'CORPORATE';
    categoryId: string;
    parentRevision: string | null;
    eligibleBranches: ReadonlyArray<string>;
  } | null;
  packages?: ReadonlyArray<{packageRevision: string; amount: string}>;
  currency: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  entries: ReadonlyArray<PriceDraftEntryDto>;
}

export interface PriceDraftRevisionDto {
  id: string;
  listId: string;
  /** null for organization-level proposal; branch UUID for branch-level proposal. */
  branchId: string | null;
  revision: number;
  reason: string;
  proposal: PriceDraftListDto;
  createdAt: string;
}

export interface PriceDraftComparisonProps {
  /** Proposed organization-scoped price draft revision (branchId must be null). */
  organizationRevision?: PriceDraftRevisionDto | null;
  /** Proposed branch-scoped price draft revision (branchId must be non-null UUID). */
  branchRevision?: PriceDraftRevisionDto | null;
  /** Optional synthetic descriptive labels keyed by exact definitionRevision UUID. */
  definitionLabels?: Readonly<Record<string, string>>;
  /** Optional synthetic descriptive labels keyed by branchId UUID. */
  branchLabels?: Readonly<Record<string, string>>;
  /** Optional section heading override. */
  heading?: string;
}

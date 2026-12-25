import { z } from 'zod';

export const CODE_REGEX = /^[A-Z0-9_-]{1,24}$/;
export const PLAIN_DECIMAL_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
export const UTC_INSTANT_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export type PriceInheritanceStatus =
  | 'INHERITED'
  | 'OVERRIDDEN'
  | 'NOT_IN_PARENT'
  | 'MISSING_BASE'
  | 'INELIGIBLE_BRANCH'
  | 'OVERLAP';

export type BulkDiffAction = 'ADDED' | 'CHANGED' | 'UNCHANGED' | 'REMOVED';

export interface PriceCategoryOption {
  id: string;
  kind: 'CUSTOMER' | 'CORPORATE';
  code: string;
  name: string;
  active: boolean;
}

export interface PriceScheduleSummaryItem {
  listId: string;
  code: string;
  name: string;
  description: string | null;
  branchId: string | null;
  categoryKind: 'CUSTOMER' | 'CORPORATE';
  categoryId: string;
  categoryCode: string;
  categoryName: string;
  currency: string;
  active: boolean;
  version: number;
  latestRevision: number;
  latestEffectiveFrom: string | null;
  latestEffectiveUntil: string | null;
}

export interface PriceCatalogEntryRow {
  itemKind: 'TEST' | 'PACKAGE';
  itemId: string;
  itemCode: string;
  itemName: string;
  departmentName: string;
  itemRevision: string;
  currency: string;
  parentRevision: string | null;
  organizationAmount: string | null;
  branchRevision: string | null;
  branchAmount: string | null;
  orgEffectiveFrom: string | null;
  orgEffectiveUntil: string | null;
  branchEffectiveFrom: string | null;
  branchEffectiveUntil: string | null;
  inheritanceStatus: PriceInheritanceStatus;
}

export interface PriceScheduleHistoryItem {
  revisionId: string;
  listId: string;
  revision: number;
  currency: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  reason: string;
  createdAt: string;
  entryCount: number;
  entries: ReadonlyArray<{
    itemKind: 'TEST' | 'PACKAGE';
    itemRevision: string;
    itemCode: string;
    itemName: string;
    amount: string;
  }>;
}

export interface BulkEditDraft {
  effectiveFrom: string;
  effectiveUntil: string;
  reason: string;
  amounts: Readonly<Record<string, string>>;
}

export interface BulkDiffPreviewRow {
  itemKind: 'TEST' | 'PACKAGE';
  itemRevision: string;
  itemCode: string;
  itemName: string;
  previousAmount: string | null;
  proposedAmount: string | null;
  action: BulkDiffAction;
}

export interface PriceMasterSaveResult {
  ok: boolean;
  status?: 'saved' | 'conflict' | 'validation_error' | 'denied' | 'network_error';
  message: string;
  newRevision?: number;
}

export const priceAmountSchema = z
  .string()
  .trim()
  .regex(PLAIN_DECIMAL_REGEX, 'Enter a nonnegative plain decimal string (no exponent or commas).');

export const utcTimestampSchema = z
  .string()
  .trim()
  .regex(UTC_INSTANT_REGEX, 'Use UTC ISO format YYYY-MM-DDTHH:mm:ssZ (up to 6 fractional digits).')
  .refine(isValidUtcInstant, 'Invalid UTC date/time.');

/** Current UTC timestamp truncated to whole seconds (YYYY-MM-DDTHH:MM:SSZ). */
export function currentUtcIso(now: Date = new Date()): string {
  return now.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Validates real UTC calendar date and clock time (rejects rollover dates like Feb 30). */
export function isValidUtcInstant(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?Z$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return false;
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second
  );
}

export const scheduleCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .transform(v => v.toUpperCase())
    .refine(v => CODE_REGEX.test(v), 'Code must be 1–24 uppercase letters, digits, hyphens or underscores.'),
  name: z.string().trim().min(1, 'Name is required.').max(160, 'Max 160 characters.'),
  categoryKind: z.enum(['CUSTOMER', 'CORPORATE']),
  categoryId: z.string().uuid('Select an active category.'),
  currency: z.string().trim().min(1, 'Currency is required.').max(16, 'Max 16 characters.'),
  branchId: z.string().uuid().nullable(),
});

export const bulkRevisionSchema = z
  .object({
    effectiveFrom: utcTimestampSchema,
    effectiveUntil: z.union([utcTimestampSchema, z.literal('')]),
    reason: z.string().trim().min(1, 'Provide a revision reason.').max(500, 'Max 500 characters.'),
    entries: z
      .array(
        z.object({
          itemKind: z.enum(['TEST', 'PACKAGE']),
          itemRevision: z.string().uuid(),
          amount: priceAmountSchema,
        }),
      )
      .min(1, 'Include at least one item entry.'),
  })
  .superRefine((value, ctx) => {
    if (value.effectiveUntil && utcOrderKey(value.effectiveUntil) <= utcOrderKey(value.effectiveFrom)) {
      ctx.addIssue({
        code: 'custom',
        path: ['effectiveUntil'],
        message: 'Effective end must be strictly after start.',
      });
    }
    const seen = new Set<string>();
    value.entries.forEach((entry, idx) => {
      const key = `${entry.itemKind}:${entry.itemRevision.toLowerCase()}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['entries', idx, 'itemRevision'],
          message: 'Duplicate item revision in batch.',
        });
      }
      seen.add(key);
    });
  });

export function utcOrderKey(utc: string): string {
  const [whole, fraction = ''] = utc.slice(0, -1).split('.');
  return whole + fraction.padEnd(6, '0');
}

function splitPlainDecimal(raw: string): { whole: string; frac: string } {
  const trimmed = raw.trim();
  const [whole = '0', frac = ''] = trimmed.split('.');
  return { whole: whole.replace(/^0+(?=\d)/, '') || '0', frac };
}

/** Exact comparison for nonnegative plain decimal strings (zero floating-point loss). */
export function compareNonNegativeDecimals(a: string, b: string): number {
  const pa = splitPlainDecimal(a);
  const pb = splitPlainDecimal(b);
  if (pa.whole.length !== pb.whole.length) return pa.whole.length < pb.whole.length ? -1 : 1;
  if (pa.whole !== pb.whole) return pa.whole < pb.whole ? -1 : 1;
  const maxFrac = Math.max(pa.frac.length, pb.frac.length);
  const fa = pa.frac.padEnd(maxFrac, '0');
  const fb = pb.frac.padEnd(maxFrac, '0');
  if (fa === fb) return 0;
  return fa < fb ? -1 : 1;
}

export function describeInheritanceStatus(status: PriceInheritanceStatus): {
  label: string;
  icon: string;
  badgeClass: string;
} {
  switch (status) {
    case 'INHERITED':
      return {
        label: 'Inherited from org',
        icon: '○',
        badgeClass: 'border-border bg-background text-foreground',
      };
    case 'OVERRIDDEN':
      return {
        label: 'Branch override',
        icon: '◆',
        badgeClass: 'border-primary/50 bg-sky-50 text-primary',
      };
    case 'NOT_IN_PARENT':
      return {
        label: 'Not in org parent',
        icon: '✕',
        badgeClass: 'border-destructive/50 bg-red-50 text-destructive',
      };
    case 'INELIGIBLE_BRANCH':
      return {
        label: 'Branch not eligible',
        icon: '✕',
        badgeClass: 'border-destructive/50 bg-red-50 text-destructive',
      };
    case 'OVERLAP':
      return {
        label: 'Window overlap',
        icon: '!',
        badgeClass: 'border-amber-700/40 bg-amber-50 text-[#92400E]',
      };
    case 'MISSING_BASE':
      return {
        label: 'Missing org default',
        icon: '!',
        badgeClass: 'border-amber-700/40 bg-amber-50 text-[#92400E]',
      };
  }
}

export function filterPriceRows(
  rows: ReadonlyArray<PriceCatalogEntryRow>,
  filters: {
    query: string;
    department: string;
    currency: string;
    status: 'ALL' | PriceInheritanceStatus;
    itemKind: 'ALL' | 'TEST' | 'PACKAGE';
  },
): PriceCatalogEntryRow[] {
  const q = filters.query.trim().toLowerCase();
  return rows.filter(row => {
    if (filters.department && row.departmentName !== filters.department) return false;
    if (filters.currency && row.currency !== filters.currency) return false;
    if (filters.status !== 'ALL' && row.inheritanceStatus !== filters.status) return false;
    if (filters.itemKind !== 'ALL' && row.itemKind !== filters.itemKind) return false;
    if (q) {
      return (
        row.itemCode.toLowerCase().includes(q) ||
        row.itemName.toLowerCase().includes(q) ||
        row.departmentName.toLowerCase().includes(q)
      );
    }
    return true;
  });
}

export function computeBulkDiffRows(
  baseline: ReadonlyArray<{
    itemKind: 'TEST' | 'PACKAGE';
    itemRevision: string;
    itemCode: string;
    itemName: string;
    amount: string | null;
  }>,
  proposedAmounts: Readonly<Record<string, string>>,
): BulkDiffPreviewRow[] {
  return baseline
    .map(item => {
      const prev = item.amount;
      const rawNext = proposedAmounts[item.itemRevision];
      const next = rawNext === undefined || rawNext.trim() === '' ? null : rawNext.trim();
      let action: BulkDiffAction;
      if (prev === null && next !== null) action = 'ADDED';
      else if (prev !== null && next === null) action = 'REMOVED';
      else if (prev === null && next === null) action = 'UNCHANGED';
      else if (prev === next) action = 'UNCHANGED';
      else action = 'CHANGED';
      return {
        itemKind: item.itemKind,
        itemRevision: item.itemRevision,
        itemCode: item.itemCode,
        itemName: item.itemName,
        previousAmount: prev,
        proposedAmount: next,
        action,
      };
    })
    .filter(row => row.previousAmount !== null || row.proposedAmount !== null);
}

export function formatUtcTimestamp(raw: string | null | undefined): string {
  if (!raw) return 'Open-ended';
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return 'Invalid timestamp';
  return new Date(parsed).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

import { z } from 'zod';
import type {
  DiscountKind,
  DiscountRestrictionItem,
  DiscountRevisionItem,
  EffectiveDiscountPreviewResult,
  OverrideMode,
} from './types';

export const DISCOUNT_CODE_REGEX = /^[A-Z0-9_-]{1,24}$/;
export const OPERATION_REGEX = /^[a-z][a-z0-9._-]{1,63}$/;
export const PLAIN_DECIMAL_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
export const UTC_INSTANT_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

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

/** Fixed-width microsecond key for exact UTC ordering across optional fractional seconds. */
export function utcOrderKey(utc: string): string {
  const [whole, fraction = ''] = utc.trim().slice(0, -1).split('.');
  return whole + fraction.padEnd(6, '0');
}

export const utcTimestampSchema = z
  .string()
  .trim()
  .regex(UTC_INSTANT_REGEX, 'Use UTC ISO format YYYY-MM-DDTHH:mm:ssZ (up to 6 fractional digits).')
  .refine(isValidUtcInstant, 'Invalid UTC date/time.');

function splitPlainDecimal(raw: string): { whole: string; frac: string } {
  const [whole = '0', frac = ''] = raw.trim().split('.');
  return { whole: whole.replace(/^0+(?=\d)/, '') || '0', frac };
}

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

export const discountRevisionSchema = z
  .object({
    kind: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
    name: z.string().trim().min(1, 'Name is required.').max(160),
    active: z.boolean(),
    maxValue: z.string().trim().regex(PLAIN_DECIMAL_REGEX, 'Enter a nonnegative plain decimal.'),
    maxOverrideValue: z.string().trim().optional().nullable(),
    unit: z.string().trim().min(1, 'Unit is required.').max(16),
    overrideMode: z.enum(['LOCKED', 'TIGHTEN_ONLY', 'BOUNDED_REPLACEMENT']),
    requiresReason: z.boolean(),
    requiresApprovalRef: z.boolean(),
    allowManualEntry: z.boolean(),
    effectiveFrom: utcTimestampSchema,
    effectiveUntil: z.union([utcTimestampSchema, z.literal('')]),
    reason: z.string().trim().min(1, 'Provide a revision reason.').max(500),
    isBranchOverride: z.boolean(),
    eligibleBranches: z.array(z.string().uuid()),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'PERCENTAGE') {
      if (v.unit !== 'PERCENT') {
        ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Percentage discounts must use unit PERCENT.' });
      }
      if (compareNonNegativeDecimals(v.maxValue, '100') > 0) {
        ctx.addIssue({ code: 'custom', path: ['maxValue'], message: 'Percentage ceiling cannot exceed 100.' });
      }
    } else if (v.unit === 'PERCENT') {
      ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Fixed amount discounts cannot use unit PERCENT.' });
    }
    if (v.maxOverrideValue && v.maxOverrideValue !== '') {
      if (v.isBranchOverride || v.overrideMode !== 'BOUNDED_REPLACEMENT') {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Override ceiling applies only to organization BOUNDED_REPLACEMENT revisions.' });
      } else if (!PLAIN_DECIMAL_REGEX.test(v.maxOverrideValue)) {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Override ceiling must be a nonnegative plain decimal.' });
      } else if (compareNonNegativeDecimals(v.maxOverrideValue, v.maxValue) < 0) {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Override ceiling cannot be lower than org default max value.' });
      } else if (v.kind === 'PERCENTAGE' && compareNonNegativeDecimals(v.maxOverrideValue, '100') > 0) {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Percentage override ceiling cannot exceed 100.' });
      }
    }
    if (v.effectiveUntil && utcOrderKey(v.effectiveUntil) <= utcOrderKey(v.effectiveFrom)) {
      ctx.addIssue({ code: 'custom', path: ['effectiveUntil'], message: 'Effective end must follow start.' });
    }
    if (v.isBranchOverride && v.overrideMode !== 'LOCKED') {
      ctx.addIssue({ code: 'custom', path: ['overrideMode'], message: 'Branch overrides are always LOCKED.' });
    }
    if (v.isBranchOverride && v.eligibleBranches.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['eligibleBranches'], message: 'Branch overrides cannot declare eligible branches.' });
    }
    if (!v.isBranchOverride && v.overrideMode === 'LOCKED' && v.eligibleBranches.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['eligibleBranches'], message: 'LOCKED org revisions cannot list eligible branches.' });
    }
  });

export const createDiscountSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform(v => v.toUpperCase())
      .refine(v => DISCOUNT_CODE_REGEX.test(v), 'Code must be 1–24 uppercase letters, digits, hyphens or underscores.'),
    kind: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
    name: z.string().trim().min(1, 'Name is required.').max(160),
    maxValue: z.string().trim().regex(PLAIN_DECIMAL_REGEX, 'Enter a nonnegative plain decimal.'),
    maxOverrideValue: z.string().trim().optional().nullable(),
    unit: z.string().trim().min(1, 'Unit is required.').max(16),
    overrideMode: z.enum(['LOCKED', 'TIGHTEN_ONLY', 'BOUNDED_REPLACEMENT']),
    requiresReason: z.boolean(),
    requiresApprovalRef: z.boolean(),
    allowManualEntry: z.boolean(),
    effectiveFrom: utcTimestampSchema,
    effectiveUntil: z.union([utcTimestampSchema, z.literal('')]),
    reason: z.string().trim().min(1, 'Provide a revision reason.').max(500),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'PERCENTAGE') {
      if (v.unit !== 'PERCENT') ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Use unit PERCENT.' });
      if (compareNonNegativeDecimals(v.maxValue, '100') > 0) {
        ctx.addIssue({ code: 'custom', path: ['maxValue'], message: 'Percentage ceiling cannot exceed 100.' });
      }
    } else if (v.unit === 'PERCENT') {
      ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Fixed amount requires a currency code, not PERCENT.' });
    }
    if (v.overrideMode === 'BOUNDED_REPLACEMENT' && v.maxOverrideValue !== undefined) {
      const cap = v.maxOverrideValue ?? '';
      if (!cap || !PLAIN_DECIMAL_REGEX.test(cap)) {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Provide a nonnegative plain decimal override ceiling.' });
      } else if (compareNonNegativeDecimals(cap, v.maxValue) < 0) {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Override ceiling cannot be lower than org default max value.' });
      } else if (v.kind === 'PERCENTAGE' && compareNonNegativeDecimals(cap, '100') > 0) {
        ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Percentage override ceiling cannot exceed 100.' });
      }
    } else if (v.overrideMode !== 'BOUNDED_REPLACEMENT' && v.maxOverrideValue) {
      ctx.addIssue({ code: 'custom', path: ['maxOverrideValue'], message: 'Override ceiling applies only to BOUNDED_REPLACEMENT.' });
    }
    if (v.effectiveUntil && utcOrderKey(v.effectiveUntil) <= utcOrderKey(v.effectiveFrom)) {
      ctx.addIssue({ code: 'custom', path: ['effectiveUntil'], message: 'End must follow start.' });
    }
  });

function windowContains(parentFrom: string, parentUntil: string | null, childFrom: string, childUntil: string | null): boolean {
  const pf = utcOrderKey(parentFrom);
  const cf = utcOrderKey(childFrom);
  if (cf < pf) return false;
  if (parentUntil === null) return true;
  return childUntil !== null && utcOrderKey(childUntil) <= utcOrderKey(parentUntil);
}

function windowIncludes(from: string, until: string | null, at: string): boolean {
  const ak = utcOrderKey(at);
  return ak >= utcOrderKey(from) && (until === null || ak < utcOrderKey(until));
}

export function validateBranchOverrideAgainstParent(
  parent: DiscountRevisionItem,
  branchId: string,
  proposed: {
    unit: string;
    maxValue: string;
    requiresReason: boolean;
    requiresApprovalRef: boolean;
    allowManualEntry: boolean;
    effectiveFrom: string;
    effectiveUntil: string | null;
  },
): string | null {
  if (parent.overrideMode === 'LOCKED') return 'Parent organization revision locks branch overrides.';
  if (!parent.eligibleBranches.includes(branchId)) return 'Selected branch is not eligible on the parent revision.';
  if (parent.unit !== proposed.unit) return `Unit mismatch: parent uses ${parent.unit}.`;
  if (!windowContains(parent.effectiveFrom, parent.effectiveUntil, proposed.effectiveFrom, proposed.effectiveUntil)) {
    return 'Branch override effective period must fit inside the parent window.';
  }
    if (parent.overrideMode === 'TIGHTEN_ONLY') {
      if (compareNonNegativeDecimals(proposed.maxValue, parent.maxValue) > 0) {
        return `Cannot exceed parent ceiling (${parent.maxValue} ${parent.unit}) under TIGHTEN_ONLY.`;
      }
      if (parent.requiresReason && !proposed.requiresReason) return 'Cannot remove requiresReason under TIGHTEN_ONLY.';
      if (parent.requiresApprovalRef && !proposed.requiresApprovalRef) {
        return 'Cannot remove requiresApprovalRef under TIGHTEN_ONLY.';
      }
      if (!parent.allowManualEntry && proposed.allowManualEntry) {
        return 'Cannot enable manual entry under TIGHTEN_ONLY.';
      }
    }
    if (parent.overrideMode === 'BOUNDED_REPLACEMENT' && parent.maxOverrideValue != null) {
      if (compareNonNegativeDecimals(proposed.maxValue, parent.maxOverrideValue) > 0) {
        return `Cannot exceed organization maximum override ceiling (${parent.maxOverrideValue} ${parent.unit}).`;
      }
    }
  return null;
}

/**
 * Pure preview of effective discount policy (org -> branch override/inherited -> active employee restrictions).
 * Mirrors OperationalPolicy + EmployeePolicy semantics without inventing stacking or tax rules.
 */
export function resolveDiscountPreview(input: {
  orgRevision: DiscountRevisionItem;
  branchOverride: DiscountRevisionItem | null;
  branchId: string;
  restrictions: ReadonlyArray<DiscountRestrictionItem>;
  membershipId: string | null;
  eventTime: string;
  evaluationTime: string;
}): EffectiveDiscountPreviewResult {
  const { orgRevision, branchOverride, branchId, restrictions, membershipId, eventTime, evaluationTime } = input;
  if (!windowIncludes(orgRevision.effectiveFrom, orgRevision.effectiveUntil, eventTime)) {
    return { ok: false, error: 'Missing organization default at selected event time.' };
  }

  let effectiveMax = orgRevision.maxValue;
  let effectiveModes = new Set<string>(
    orgRevision.allowManualEntry ? ['ALLOW_MANUAL', 'RESTRICTED_ONLY'] : ['RESTRICTED_ONLY'],
  );
  let effectiveChecks = new Set<string>(['BASELINE']);
  if (orgRevision.requiresReason) effectiveChecks.add('REASON');
  if (orgRevision.requiresApprovalRef) effectiveChecks.add('APPROVAL_REF');

  let inheritanceStatus: 'INHERITED' | 'OVERRIDDEN' = 'INHERITED';
  if (branchOverride && branchOverride.branchId === branchId &&
      windowIncludes(branchOverride.effectiveFrom, branchOverride.effectiveUntil, eventTime)) {
    const violation = validateBranchOverrideAgainstParent(orgRevision, branchId, branchOverride);
    if (violation) return { ok: false, error: violation };
    effectiveMax = branchOverride.maxValue;
    effectiveModes = new Set<string>(
      branchOverride.allowManualEntry ? ['ALLOW_MANUAL', 'RESTRICTED_ONLY'] : ['RESTRICTED_ONLY'],
    );
    effectiveChecks = new Set<string>(['BASELINE']);
    if (branchOverride.requiresReason) effectiveChecks.add('REASON');
    if (branchOverride.requiresApprovalRef) effectiveChecks.add('APPROVAL_REF');
    inheritanceStatus = 'OVERRIDDEN';
  }

  const appliedRestrictionIds: string[] = [];
  if (membershipId) {
    const applicable = restrictions.filter(
      r =>
        !r.revoked &&
        r.membershipId === membershipId &&
        r.definitionId === orgRevision.definitionId &&
        (r.branchId === null || r.branchId === branchId) &&
        windowIncludes(r.validFrom, r.validUntil, evaluationTime),
    );
    for (const r of applicable) {
      if (r.kind === 'CEILING') {
        if (!r.ceiling || !r.unit) return { ok: false, error: `Invalid ceiling restriction ${r.id}.` };
        if (r.unit !== orgRevision.unit) {
          return { ok: false, error: `Incompatible unit on restriction ${r.id} (${r.unit} vs ${orgRevision.unit}).` };
        }
        if (compareNonNegativeDecimals(r.ceiling, effectiveMax) < 0) effectiveMax = r.ceiling;
        appliedRestrictionIds.push(r.id);
      } else if (r.kind === 'SUBSET') {
        const allowed = new Set(r.items ?? []);
        effectiveModes = new Set([...effectiveModes].filter(m => allowed.has(m)));
        if (effectiveModes.size === 0) {
          return { ok: false, error: `Restriction ${r.id} leaves no permitted entry mode.` };
        }
        appliedRestrictionIds.push(r.id);
      } else if (r.kind === 'ADD_CHECKS') {
        for (const item of r.items ?? []) effectiveChecks.add(item);
        appliedRestrictionIds.push(r.id);
      }
    }
  }

  return {
    ok: true,
    inheritanceStatus,
    overrideMode: orgRevision.overrideMode as OverrideMode,
    maxValue: effectiveMax,
    unit: orgRevision.unit,
    entryModes: [...effectiveModes].sort(),
    requiredChecks: [...effectiveChecks].sort(),
    appliedRestrictionIds,
  };
}

export function describeOverrideMode(mode: OverrideMode): string {
  switch (mode) {
    case 'LOCKED': return 'Locked (no branch overrides)';
    case 'TIGHTEN_ONLY': return 'Tighten only';
    case 'BOUNDED_REPLACEMENT': return 'Bounded replacement';
  }
}

export function describeDiscountKind(kind: DiscountKind): string {
  return kind === 'PERCENTAGE' ? 'Percentage (%)' : 'Fixed amount';
}

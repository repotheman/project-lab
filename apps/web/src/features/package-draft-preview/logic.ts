import { z } from 'zod';
import type {
  AvailableTestRevisionOption,
  ComponentChangeKind,
  PackageComponentDiffRow,
} from './types';

export const PACKAGE_CODE_REGEX = /^[A-Z0-9_-]{1,24}$/;
export const PLAIN_DECIMAL_REGEX = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

export const packageFormSchema = z.object({
  kind: z.enum(['PACKAGE', 'PROFILE']),
  code: z
    .string()
    .trim()
    .transform(v => v.toUpperCase())
    .refine(v => PACKAGE_CODE_REGEX.test(v), 'Code must be 1–24 uppercase letters, digits, hyphens or underscores.'),
  name: z.string().trim().min(1, 'Package name is required.').max(160, 'Max 160 characters.'),
  description: z.string().trim().max(500, 'Max 500 characters.'),
  reason: z.string().trim().min(1, 'Provide a revision reason.').max(500, 'Max 500 characters.'),
  proposedAmount: z.union([
    z.literal(''),
    z.string().trim().regex(PLAIN_DECIMAL_REGEX, 'Proposed price must be a nonnegative plain decimal.'),
  ]),
  proposedCurrency: z.string().trim().max(16),
});

/**
 * Validates that a package component list is non-empty and contains zero duplicate revisions
 * AND zero duplicate test identities (blocking two different clinical revisions of the same test).
 */
export function validateUniqueTestEntries(
  members: ReadonlyArray<AvailableTestRevisionOption>,
): string | null {
  if (members.length === 0) return 'Include at least one test from Test Master.';
  const seenRevisions = new Set<string>();
  const seenTests = new Map<string, string>();
  for (const m of members) {
    if (seenRevisions.has(m.definitionRevision)) {
      return `Duplicate test revision for ${m.testCode}.`;
    }
    seenRevisions.add(m.definitionRevision);
    const prior = seenTests.get(m.testId);
    if (prior) {
      return `Duplicate test entry: ${m.testCode} is already included (cannot add multiple revisions of the same test).`;
    }
    seenTests.set(m.testId, m.testCode);
  }
  return null;
}

export function diffPackageComponents(
  previous: ReadonlyArray<AvailableTestRevisionOption>,
  next: ReadonlyArray<AvailableTestRevisionOption>,
): PackageComponentDiffRow[] {
  const prevMap = new Map<string, { item: AvailableTestRevisionOption; ordinal: number }>();
  previous.forEach((item, ordinal) => prevMap.set(item.testId, { item, ordinal }));
  const nextMap = new Map<string, { item: AvailableTestRevisionOption; ordinal: number }>();
  next.forEach((item, ordinal) => nextMap.set(item.testId, { item, ordinal }));

  const order = Array.from(new Set([...next.map(m => m.testId), ...previous.map(m => m.testId)]));
  return order.map(testId => {
    const before = prevMap.get(testId);
    const after = nextMap.get(testId);
    let change: ComponentChangeKind;
    if (!before && after) change = 'ADDED';
    else if (before && !after) change = 'REMOVED';
    else if (before!.item.definitionRevision !== after!.item.definitionRevision) change = 'REVISION_CHANGED';
    else if (before!.ordinal !== after!.ordinal) change = 'REORDERED';
    else change = 'UNCHANGED';
    const meta = after?.item ?? before!.item;
    return {
      testId,
      testCode: meta.testCode,
      testName: meta.testName,
      previousRevision: before?.item.definitionRevision ?? null,
      nextRevision: after?.item.definitionRevision ?? null,
      previousOrdinal: before?.ordinal ?? null,
      nextOrdinal: after?.ordinal ?? null,
      change,
    };
  });
}

export function detectPackageOverlaps(
  candidateMembers: ReadonlyArray<AvailableTestRevisionOption>,
  otherActivePackages: ReadonlyArray<{ code: string; testIds: ReadonlyArray<string> }>,
): Array<{ testCode: string; sharedWith: string[] }> {
  const out: Array<{ testCode: string; sharedWith: string[] }> = [];
  for (const m of candidateMembers) {
    const sharedWith = otherActivePackages
      .filter(pkg => pkg.testIds.includes(m.testId))
      .map(pkg => pkg.code);
    if (sharedWith.length > 0) out.push({ testCode: m.testCode, sharedWith });
  }
  return out;
}

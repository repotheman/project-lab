import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type * as ReactType from 'react';
import type * as ReactDomServerType from 'react-dom/server';
import type * as TsType from 'typescript';
import type * as LogicModule from './logic';
import type * as DecimalModule from '../catalog/drafts/decimal';
import type * as FixturesModule from './synthetic-fixtures';
import type { DiscountMasterWorkspaceProps } from './discount-master-workspace';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

describe('DiscountMasterWorkspace isolated suite', () => {
  let logic: typeof LogicModule;
  let decimal: typeof DecimalModule;
  let fixtures: typeof FixturesModule;
  let component: { DiscountMasterWorkspace: (props: DiscountMasterWorkspaceProps) => ReactType.ReactElement | null };
  let React: typeof ReactType;
  let renderToStaticMarkup: (typeof ReactDomServerType)['renderToStaticMarkup'];

  before(() => {
    const ts = WEB_REQUIRE('typescript') as typeof TsType;
    React = WEB_REQUIRE('react') as typeof ReactType;
    ({ renderToStaticMarkup } = WEB_REQUIRE('react-dom/server') as typeof ReactDomServerType);

    const compileModule = (sourceName: string, localDeps: Record<string, unknown> = {}): unknown => {
      const sourcePath = path.join(FEATURE_DIR, sourceName);
      const source = fs.readFileSync(sourcePath, 'utf8');
      const result = ts.transpileModule(source, {
        fileName: sourceName,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      });
      const mod: { exports: unknown } = { exports: {} };
      const localRequire = (id: string) => (id in localDeps ? localDeps[id] : WEB_REQUIRE(id));
      const wrapper = vm.runInThisContext(
        `(function(exports, require, module, __filename, __dirname) {\n${result.outputText}\n})`,
        { filename: sourcePath },
      ) as (...args: unknown[]) => void;
      wrapper(mod.exports, localRequire, mod, sourcePath, FEATURE_DIR);
      return mod.exports;
    };

    logic = compileModule('logic.ts') as typeof LogicModule;
    decimal = compileModule('../catalog/drafts/decimal.ts') as typeof DecimalModule;
    fixtures = compileModule('synthetic-fixtures.ts') as typeof FixturesModule;
    component = compileModule('discount-master-workspace.tsx', { './logic': logic }) as typeof component;
  });

  it('enforces percentage <= 100, unit discipline, TIGHTEN_ONLY overrides, and employee restriction narrowing', () => {
    const base = {
      code: 'SYN_TEST',
      kind: 'PERCENTAGE' as const,
      name: 'Synthetic pct',
      maxValue: '15.00',
      unit: 'PERCENT',
      overrideMode: 'TIGHTEN_ONLY' as const,
      requiresReason: true,
      requiresApprovalRef: false,
      allowManualEntry: true,
      effectiveFrom: '2027-01-01T00:00:00Z',
      effectiveUntil: '2027-12-31T23:59:59Z',
      reason: 'Fixture',
    };
    assert.equal(logic.createDiscountSchema.safeParse(base).success, true);
    assert.equal(logic.createDiscountSchema.safeParse({ ...base, maxValue: '100.01' }).success, false);
    assert.equal(logic.createDiscountSchema.safeParse({ ...base, unit: 'SYN' }).success, false);
    assert.equal(logic.createDiscountSchema.safeParse({ ...base, kind: 'FIXED_AMOUNT', unit: 'PERCENT' }).success, false);

    const orgRev = fixtures.SYNTHETIC_DISCOUNT_REVISIONS[0];
    // Tightening allowed on eligible branch
    assert.equal(logic.validateBranchOverrideAgainstParent(orgRev, fixtures.SYNTHETIC_BRANCH_A.id, {
      unit: 'PERCENT', maxValue: '10.00', requiresReason: true, requiresApprovalRef: true,
      allowManualEntry: true, effectiveFrom: '2027-02-01T00:00:00Z', effectiveUntil: '2027-06-01T00:00:00Z',
    }), null);
    // Loosening ceiling denied
    assert.match(logic.validateBranchOverrideAgainstParent(orgRev, fixtures.SYNTHETIC_BRANCH_A.id, {
      unit: 'PERCENT', maxValue: '16.00', requiresReason: true, requiresApprovalRef: false,
      allowManualEntry: true, effectiveFrom: '2027-02-01T00:00:00Z', effectiveUntil: '2027-06-01T00:00:00Z',
    }) ?? '', /Cannot exceed parent ceiling/);
    // Ineligible branch denied
    assert.match(logic.validateBranchOverrideAgainstParent(orgRev, fixtures.SYNTHETIC_BRANCH_B.id, {
      unit: 'PERCENT', maxValue: '10.00', requiresReason: true, requiresApprovalRef: false,
      allowManualEntry: true, effectiveFrom: '2027-02-01T00:00:00Z', effectiveUntil: '2027-06-01T00:00:00Z',
    }) ?? '', /not eligible/);

    // Effective preview applies branch override (10.00) then employee ceiling (5.00)
    const effective = logic.resolveDiscountPreview({
      orgRevision: orgRev,
      branchOverride: fixtures.SYNTHETIC_DISCOUNT_REVISIONS[1],
      branchId: fixtures.SYNTHETIC_BRANCH_A.id,
      restrictions: fixtures.SYNTHETIC_RESTRICTIONS,
      membershipId: fixtures.SYNTHETIC_EMP_1.membershipId,
      eventTime: '2027-03-01T00:00:00Z',
      evaluationTime: '2027-03-01T00:00:00Z',
    });
    assert.equal(effective.ok, true);
    assert.equal(effective.inheritanceStatus, 'OVERRIDDEN');
    assert.equal(effective.maxValue, '5.00');
    assert.deepEqual(effective.appliedRestrictionIds, [fixtures.SYNTHETIC_RESTRICTIONS[0].id]);

    // Unit mismatch fails closed
    const badUnit = logic.resolveDiscountPreview({
      orgRevision: orgRev,
      branchOverride: null,
      branchId: fixtures.SYNTHETIC_BRANCH_A.id,
      restrictions: [{ ...fixtures.SYNTHETIC_RESTRICTIONS[0], unit: 'SYN' }],
      membershipId: fixtures.SYNTHETIC_EMP_1.membershipId,
      eventTime: '2027-03-01T00:00:00Z',
      evaluationTime: '2027-03-01T00:00:00Z',
    });
    assert.equal(badUnit.ok, false);
    assert.match(badUnit.error ?? '', /Incompatible unit/);
  });

  it('renders draft warning, effective preview, and hides write controls when unauthorized', () => {
    const html = renderToStaticMarkup(React.createElement(component.DiscountMasterWorkspace, {
      organizationName: 'Synthetic <Lab> & Partners',
      selectedBranchId: fixtures.SYNTHETIC_BRANCH_A.id,
      branches: [fixtures.SYNTHETIC_BRANCH_A, fixtures.SYNTHETIC_BRANCH_B],
      employees: [fixtures.SYNTHETIC_EMP_1],
      canManage: true,
      canRestrict: true,
      definitions: fixtures.SYNTHETIC_DISCOUNT_SUMMARIES,
      revisions: fixtures.SYNTHETIC_DISCOUNT_REVISIONS,
      restrictions: fixtures.SYNTHETIC_RESTRICTIONS,
      auditLog: fixtures.SYNTHETIC_AUDIT_LOG,
      selectedDefinitionId: fixtures.SYNTHETIC_DEF_PCT_ID,
    }));
    assert.match(html, /Q08\/Q09 financial validation pending/);
    assert.match(html, /Synthetic &lt;Lab&gt; &amp; Partners/);
    assert.doesNotMatch(html, /Synthetic <Lab>/);
    assert.match(html, /SYN_PCT/);
    assert.match(html, /5\.00 PERCENT/);
    assert.match(html, /New discount definition/);

    const readOnly = renderToStaticMarkup(React.createElement(component.DiscountMasterWorkspace, {
      organizationName: 'Synthetic Lab',
      selectedBranchId: fixtures.SYNTHETIC_BRANCH_A.id,
      branches: [fixtures.SYNTHETIC_BRANCH_A],
      employees: [fixtures.SYNTHETIC_EMP_1],
      canManage: false,
      canRestrict: false,
      definitions: fixtures.SYNTHETIC_DISCOUNT_SUMMARIES,
      revisions: fixtures.SYNTHETIC_DISCOUNT_REVISIONS,
      restrictions: fixtures.SYNTHETIC_RESTRICTIONS,
      auditLog: fixtures.SYNTHETIC_AUDIT_LOG,
      selectedDefinitionId: fixtures.SYNTHETIC_DEF_PCT_ID,
    }));
    assert.doesNotMatch(readOnly, /New discount definition/);
  });

  it('removes hardcoded dates, validates intervals/bounds/decimals, and honors future-dated windows', () => {
    for (const rel of ['live-discount-master.tsx', 'discount-master-workspace.tsx', '../organization/discount-restrictions.tsx']) {
      const src = fs.readFileSync(path.join(FEATURE_DIR, rel), 'utf8');
      assert.doesNotMatch(src, /202[67]-/);
    }

    assert.equal(logic.currentUtcIso(new Date('2026-12-24T09:08:07.999Z')), '2026-12-24T09:08:07Z');
    assert.equal(logic.isValidUtcInstant('2027-02-30T00:00:00Z'), false);
    assert.equal(logic.isValidUtcInstant('2027-04-31T00:00:00Z'), false);
    assert.equal(logic.isValidUtcInstant('2028-02-29T12:00:00.5Z'), true);

    const boundedBase = {
      code: 'SYN_BND',
      kind: 'FIXED_AMOUNT' as const,
      name: 'Synthetic bounded',
      maxValue: '50.00',
      maxOverrideValue: '120.00',
      unit: 'SYN',
      overrideMode: 'BOUNDED_REPLACEMENT' as const,
      requiresReason: true,
      requiresApprovalRef: false,
      allowManualEntry: true,
      effectiveFrom: '2029-01-01T00:00:00Z',
      effectiveUntil: '2030-01-01T00:00:00Z',
      reason: 'Future bounded policy',
    };
    assert.equal(logic.createDiscountSchema.safeParse(boundedBase).success, true);
    // Invalid calendar date rejected
    assert.equal(logic.createDiscountSchema.safeParse({ ...boundedBase, effectiveFrom: '2027-02-30T00:00:00Z' }).success, false);
    // Fractional-second reversed interval (.5Z -> Z) rejected
    assert.equal(logic.createDiscountSchema.safeParse({
      ...boundedBase,
      effectiveFrom: '2029-01-01T00:00:00.5Z',
      effectiveUntil: '2029-01-01T00:00:00Z',
    }).success, false);
    // BOUNDED_REPLACEMENT override ceiling lower than default rejected
    assert.equal(logic.createDiscountSchema.safeParse({ ...boundedBase, maxOverrideValue: '49.99' }).success, false);
    // Percentage override ceiling > 100 rejected
    assert.equal(logic.createDiscountSchema.safeParse({
      ...boundedBase,
      kind: 'PERCENTAGE',
      unit: 'PERCENT',
      maxValue: '20.00',
      maxOverrideValue: '100.01',
    }).success, false);
    // discountRevisionSchema enforces same interval and override ceiling rules
    assert.equal(logic.discountRevisionSchema.safeParse({
      kind: 'FIXED_AMOUNT',
      name: 'Bad rev',
      active: true,
      maxValue: '50.00',
      maxOverrideValue: '40.00',
      unit: 'SYN',
      overrideMode: 'BOUNDED_REPLACEMENT',
      requiresReason: true,
      requiresApprovalRef: false,
      allowManualEntry: true,
      effectiveFrom: '2029-01-01T00:00:00Z',
      effectiveUntil: '2029-02-01T00:00:00Z',
      reason: 'Too low cap',
      isBranchOverride: false,
      eligibleBranches: [],
    }).success, false);

    // High-precision decimal comparison (beyond JS Number.MAX_SAFE_INTEGER / IEEE-754 precision)
    assert.equal(logic.compareNonNegativeDecimals('0.0000001', '0.0000002'), -1);
    assert.equal(logic.compareNonNegativeDecimals('10000000000000000.0050', '10000000000000000.0051'), -1);
    assert.equal(logic.compareNonNegativeDecimals('15.0000', '15'), 0);

    // Future-dated employee restriction is inactive before validFrom and active at/after validFrom
    const orgRev = {
      ...fixtures.SYNTHETIC_DISCOUNT_REVISIONS[0],
      effectiveFrom: '2029-01-01T00:00:00Z',
      effectiveUntil: '2030-01-01T00:00:00Z',
    };
    const futureRestriction = {
      ...fixtures.SYNTHETIC_RESTRICTIONS[0],
      ceiling: '0.0000001',
      unit: 'PERCENT',
      validFrom: '2029-06-01T00:00:00Z',
      validUntil: null,
    };
    const before = logic.resolveDiscountPreview({
      orgRevision: orgRev,
      branchOverride: null,
      branchId: fixtures.SYNTHETIC_BRANCH_A.id,
      restrictions: [futureRestriction],
      membershipId: fixtures.SYNTHETIC_EMP_1.membershipId,
      eventTime: '2029-05-31T23:59:59Z',
      evaluationTime: '2029-05-31T23:59:59.999999Z',
    });
    assert.equal(before.ok, true);
    assert.equal(before.maxValue, orgRev.maxValue);
    assert.deepEqual(before.appliedRestrictionIds, []);

    const atStart = logic.resolveDiscountPreview({
      orgRevision: orgRev,
      branchOverride: null,
      branchId: fixtures.SYNTHETIC_BRANCH_A.id,
      restrictions: [futureRestriction],
      membershipId: fixtures.SYNTHETIC_EMP_1.membershipId,
      eventTime: '2029-06-01T00:00:00Z',
      evaluationTime: '2029-06-01T00:00:00Z',
    });
    assert.equal(atStart.ok, true);
    assert.equal(atStart.maxValue, '0.0000001');
    assert.deepEqual(atStart.appliedRestrictionIds, [futureRestriction.id]);

    // Fractional-second eventTime strictly before effectiveFrom is excluded
    const fractionalBefore = logic.resolveDiscountPreview({
      orgRevision: { ...orgRev, effectiveFrom: '2029-01-01T00:00:00.5Z' },
      branchOverride: null,
      branchId: fixtures.SYNTHETIC_BRANCH_A.id,
      restrictions: [],
      membershipId: null,
      eventTime: '2029-01-01T00:00:00Z',
      evaluationTime: '2029-01-01T00:00:00Z',
    });
    assert.equal(fractionalBefore.ok, false);

    // JSON decimal preservation keeps exact plain strings without exponent notation
    const parsed = decimal.parseJsonPreservingDecimalFields(
      '{"orgMaxValue":"0.0000001","maxValue":15.00,"maxOverrideValue":120.0000,"ceiling":"0.0000005"}',
      new Set(['orgMaxValue', 'maxValue', 'maxOverrideValue', 'ceiling']),
    ) as Record<string, string>;
    assert.equal(parsed.orgMaxValue, '0.0000001');
    assert.equal(parsed.maxValue, '15.00');
    assert.equal(parsed.maxOverrideValue, '120.0000');
    assert.equal(parsed.ceiling, '0.0000005');
  });
});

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
import type * as LogicModule from './price-master-logic';
import type * as DecimalModule from '../catalog/drafts/decimal';
import type { PriceMasterWorkspaceProps } from './price-master-workspace';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

describe('PriceMasterWorkspace isolated suite', () => {
  let logic: typeof LogicModule;
  let decimal: typeof DecimalModule;
  let component: { PriceMasterWorkspace: (props: PriceMasterWorkspaceProps) => ReactType.ReactElement | null };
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

    logic = compileModule('price-master-logic.ts') as typeof LogicModule;
    decimal = compileModule('../catalog/drafts/decimal.ts') as typeof DecimalModule;
    component = compileModule('price-master-workspace.tsx', {
      './price-master-logic': logic,
    }) as typeof component;
  });

  const baseProps: PriceMasterWorkspaceProps = {
    organizationName: 'Synthetic Lab',
    selectedBranchId: '00000000-0000-4000-8000-000000000201',
    selectedBranchName: 'Synthetic Site 1',
    canEdit: true,
    categories: [{ id: '00000000-0000-4000-8000-000000000301', kind: 'CUSTOMER', code: 'SYN_CAT', name: 'Synthetic Walk-in', active: true }],
    schedules: [{
      listId: '00000000-0000-4000-8000-000000000401',
      code: 'SYN_LIST',
      name: 'Synthetic Base List',
      description: null,
      branchId: null,
      categoryKind: 'CUSTOMER',
      categoryId: '00000000-0000-4000-8000-000000000301',
      categoryCode: 'SYN_CAT',
      categoryName: 'Synthetic Walk-in',
      currency: 'SYN',
      active: true,
      version: 0,
      latestRevision: 1,
      latestEffectiveFrom: '2027-01-01T00:00:00Z',
      latestEffectiveUntil: null,
    }],
    rows: [
      {
        itemKind: 'TEST',
        itemId: '00000000-0000-4000-8000-000000000501',
        itemCode: 'SYN_A',
        itemName: 'Synthetic Assay A',
        departmentName: 'Synthetic Dept 1',
        itemRevision: '00000000-0000-4000-8000-000000000601',
        currency: 'SYN',
        parentRevision: '00000000-0000-4000-8000-000000000701',
        organizationAmount: '100.0050',
        branchRevision: null,
        branchAmount: null,
        orgEffectiveFrom: '2027-01-01T00:00:00Z',
        orgEffectiveUntil: null,
        branchEffectiveFrom: null,
        branchEffectiveUntil: null,
        inheritanceStatus: 'INHERITED',
      },
      {
        itemKind: 'TEST',
        itemId: '00000000-0000-4000-8000-000000000502',
        itemCode: 'SYN_B',
        itemName: 'Synthetic Assay B',
        departmentName: 'Synthetic Dept 2',
        itemRevision: '00000000-0000-4000-8000-000000000602',
        currency: 'SYN',
        parentRevision: '00000000-0000-4000-8000-000000000701',
        organizationAmount: '200.0000',
        branchRevision: '00000000-0000-4000-8000-000000000702',
        branchAmount: '185.2500',
        orgEffectiveFrom: '2027-01-01T00:00:00Z',
        orgEffectiveUntil: null,
        branchEffectiveFrom: '2027-02-01T00:00:00Z',
        branchEffectiveUntil: '2027-06-01T00:00:00Z',
        inheritanceStatus: 'OVERRIDDEN',
      },
    ],
    history: [],
    selectedScheduleId: '00000000-0000-4000-8000-000000000401',
  };

  it('validates exact decimals, reversed periods, duplicate batch items, and computes bulk diffs', () => {
    assert.equal(logic.compareNonNegativeDecimals('10000000000000000000.0050', '10000000000000000000.0051'), -1);
    assert.equal(logic.compareNonNegativeDecimals('10.500', '10.5'), 0);

    const valid = logic.bulkRevisionSchema.safeParse({
      effectiveFrom: '2027-01-01T00:00:00Z',
      effectiveUntil: '2027-02-01T00:00:00Z',
      reason: 'Synthetic bulk adjustment',
      entries: [{ itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '105.0050' }],
    });
    assert.equal(valid.success, true);

    assert.equal(logic.bulkRevisionSchema.safeParse({
      effectiveFrom: '2027-02-01T00:00:00Z',
      effectiveUntil: '2027-02-01T00:00:00Z',
      reason: 'Bad window',
      entries: [{ itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '10.00' }],
    }).success, false);

    assert.equal(logic.bulkRevisionSchema.safeParse({
      effectiveFrom: '2027-01-01T00:00:00Z',
      effectiveUntil: '',
      reason: 'Dup entry',
      entries: [
        { itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '10.00' },
        { itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '12.00' },
      ],
    }).success, false);

    assert.equal(logic.priceAmountSchema.safeParse('1e4').success, false);
    assert.equal(logic.priceAmountSchema.safeParse('-1.00').success, false);

    const diff = logic.computeBulkDiffRows(
      [
        { itemKind: 'TEST', itemRevision: 'a', itemCode: 'A', itemName: 'A', amount: '10.00' },
        { itemKind: 'TEST', itemRevision: 'b', itemCode: 'B', itemName: 'B', amount: '20.00' },
        { itemKind: 'TEST', itemRevision: 'c', itemCode: 'C', itemName: 'C', amount: null },
        { itemKind: 'TEST', itemRevision: 'd', itemCode: 'D', itemName: 'D', amount: '30.00' },
      ],
      { a: '10.00', b: '25.00', c: '5.50', d: '' },
    );
    assert.deepEqual(diff.map(r => r.action), ['UNCHANGED', 'CHANGED', 'ADDED', 'REMOVED']);
  });

  it('filters by code, department, currency, and inheritance status', () => {
    assert.equal(logic.filterPriceRows(baseProps.rows, { query: 'syn_b', department: '', currency: '', status: 'ALL', itemKind: 'ALL' }).length, 1);
    assert.equal(logic.filterPriceRows(baseProps.rows, { query: '', department: 'Synthetic Dept 1', currency: '', status: 'INHERITED', itemKind: 'TEST' }).length, 1);
    assert.equal(logic.filterPriceRows(baseProps.rows, { query: '', department: '', currency: 'OTHER', status: 'ALL', itemKind: 'ALL' }).length, 0);
  });

  it('renders draft warning, verbatim decimals, inherited/overridden badges, and zero checkout/tax controls', () => {
    const html = renderToStaticMarkup(React.createElement(component.PriceMasterWorkspace, baseProps));
    assert.match(html, /Isolated draft preview — not connected to live pricing/);
    assert.match(html, /100\.0050 SYN/);
    assert.match(html, /185\.2500 SYN/);
    assert.match(html, /Inherited from org/);
    assert.match(html, /Branch override/);
    assert.match(html, /Bulk edit/);
    assert.doesNotMatch(html, /Approve price|Publish price|Activate price|Apply tax|Checkout/i);

    const readOnlyHtml = renderToStaticMarkup(
      React.createElement(component.PriceMasterWorkspace, { ...baseProps, canEdit: false }),
    );
    assert.doesNotMatch(readOnlyHtml, /Bulk edit/);
  });

  it('removes hardcoded dates, validates calendar instants and fractional-second intervals, and preserves exact decimals', () => {
    for (const file of ['price-master-workspace.tsx', 'live-price-master.tsx']) {
      const src = fs.readFileSync(path.join(FEATURE_DIR, file), 'utf8');
      assert.doesNotMatch(src, /202[67]-/);
    }

    const fixedNow = new Date('2026-12-24T15:30:45.678Z');
    assert.equal(logic.currentUtcIso(fixedNow), '2026-12-24T15:30:45Z');
    assert.equal(logic.isValidUtcInstant('2027-02-30T00:00:00Z'), false);
    assert.equal(logic.isValidUtcInstant('2027-13-01T00:00:00Z'), false);
    assert.equal(logic.isValidUtcInstant('2028-02-29T23:59:59.123456Z'), true);

    // Invalid calendar date rejected
    assert.equal(logic.bulkRevisionSchema.safeParse({
      effectiveFrom: '2027-02-30T00:00:00Z',
      effectiveUntil: '',
      reason: 'Rollover date',
      entries: [{ itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '10.0000' }],
    }).success, false);

    // Reversed fractional-second interval (.5Z > Z) rejected
    assert.equal(logic.bulkRevisionSchema.safeParse({
      effectiveFrom: '2027-01-01T00:00:00.5Z',
      effectiveUntil: '2027-01-01T00:00:00Z',
      reason: 'Fractional reverse',
      entries: [{ itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '10.0000' }],
    }).success, false);

    // Future-dated valid schedule accepted
    assert.equal(logic.bulkRevisionSchema.safeParse({
      effectiveFrom: '2029-06-01T00:00:00Z',
      effectiveUntil: '2030-01-01T00:00:00Z',
      reason: 'Future schedule',
      entries: [{ itemKind: 'TEST', itemRevision: '00000000-0000-4000-8000-000000000601', amount: '0.0000001' }],
    }).success, true);

    // Preserves arbitrary precision and trailing zeros across price & discount numeric JSON keys
    const keys = new Set(['organizationAmount', 'branchAmount', 'orgMaxValue', 'maxValue', 'maxOverrideValue', 'ceiling']);
    const parsed = decimal.parseJsonPreservingDecimalFields(
      '{"organizationAmount":12345678901234567890.0000100,"branchAmount":15.0000,"orgMaxValue":0.0000001,"maxValue":50.00,"maxOverrideValue":120.000,"ceiling":15.00}',
      keys,
    ) as Record<string, string>;
    assert.equal(parsed.organizationAmount, '12345678901234567890.0000100');
    assert.equal(parsed.branchAmount, '15.0000');
    assert.equal(parsed.orgMaxValue, '0.0000001');
    assert.equal(parsed.maxValue, '50.00');
    assert.equal(parsed.maxOverrideValue, '120.000');
    assert.equal(parsed.ceiling, '15.00');

    // Workspace source initializes from saved latestEffectiveFrom when present, else currentUtcIso()
    const wsSrc = fs.readFileSync(path.join(FEATURE_DIR, 'price-master-workspace.tsx'), 'utf8');
    assert.match(wsSrc, /setEffectiveFrom\(activeSchedule\?\.latestEffectiveFrom \?\? currentUtcIso\(\)\)/);
    assert.match(wsSrc, /Initialized from saved revision/);
    assert.match(wsSrc, /Defaults to current UTC time/);
  });
});

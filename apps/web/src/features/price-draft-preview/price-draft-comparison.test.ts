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
import type * as PresentationModule from './presentation';
import type * as FixturesModule from './synthetic-fixtures';
import type { PriceDraftComparisonProps } from './types';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

interface ComparisonExports {
  PriceDraftComparison: (props: PriceDraftComparisonProps) => ReactType.ReactElement | null;
}

describe('PriceDraftComparison isolated synthetic suite', () => {
  let presentation: typeof PresentationModule;
  let fixtures: typeof FixturesModule;
  let component: ComparisonExports;
  let editor: typeof import('./price-draft-editor');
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
      const localRequire = (specifier: string) =>
        specifier in localDeps ? localDeps[specifier] : WEB_REQUIRE(specifier);
      const wrapper = vm.runInThisContext(
        `(function(exports, require, module, __filename, __dirname) {\n${result.outputText}\n})`,
        { filename: sourcePath },
      ) as (
        exports: unknown,
        require: (id: string) => unknown,
        module: { exports: unknown },
        filename: string,
        dirname: string,
      ) => void;
      wrapper(mod.exports, localRequire, mod, sourcePath, FEATURE_DIR);
      return mod.exports;
    };

    presentation = compileModule('presentation.ts') as typeof PresentationModule;
    fixtures = compileModule('synthetic-fixtures.ts') as typeof FixturesModule;
    editor = compileModule('price-draft-editor.tsx') as typeof editor;
    component = compileModule('price-draft-comparison.tsx', {
      './presentation': presentation,
    }) as ComparisonExports;
  });

  it('preserves exact amounts and rejects reversed periods, duplicate revisions and invalid prices', () => {
    const source = fixtures.SYNTHETIC_BRANCH_PRICE_DRAFT;
    const html = renderToStaticMarkup(React.createElement(editor.PriceDraftEditor, {
      source, definitions: fixtures.SYNTHETIC_DEFINITION_LABELS, onPreview: () => assert.fail(),
    }));
    assert.match(html, /Preview changes/);
    assert.match(html, /140\.0050/);
    const item = { ...source.proposal.entries[0], amount: '12345678901234567890.0000100' };
    const form = { ...source.proposal, reason: 'Synthetic', entries: [item],
      effectiveFrom: '2027-01-01T00:00:00.000001Z', effectiveUntil: '2027-01-01T00:00:00.000002Z' };
    assert.equal(editor.priceForm.parse(form).entries[0].amount, item.amount);
    const bundle = {packageRevision: fixtures.SYNTHETIC_DEF_REV_BETA, amount: '21.10000'};
    const packageOnly = {...form,entries:[],packages:[bundle]};
    assert.equal(editor.priceForm.parse(packageOnly).packages?.[0].amount,bundle.amount);
    assert.equal(editor.priceForm.safeParse({...packageOnly,packages:[bundle,bundle]}).success,false);
    assert.equal(editor.priceForm.safeParse({...packageOnly,packages:[]}).success,false);
    assert.equal(editor.priceForm.safeParse({ ...form, effectiveUntil: form.effectiveFrom }).success, false);
    assert.equal(editor.priceForm.safeParse({ ...form, entries: [item, item] }).success, false);
    for (const amount of ['-1', '1e2', 'NaN', '']) {
      assert.equal(editor.priceForm.safeParse({ ...form, entries: [{ ...item, amount }] }).success, false);
    }
  });

  const renderPreview = (props: PriceDraftComparisonProps): string =>
    renderToStaticMarkup(React.createElement(component.PriceDraftComparison, props));

  it('compares exact decimal strings, effective dates, and exact definition revision UUIDs verbatim', () => {
    const html = renderPreview(fixtures.SYNTHETIC_PRICE_DRAFT_FIXTURES);

    assert.match(html, /Synthetic draft preview — not an approved or active price list/);
    assert.match(html, /No winning price is resolved/);
    assert.match(html, /125\.5000/);
    assert.match(html, /140\.0050/);
    assert.match(html, /80\.00/);
    assert.match(html, /45\.1250/);
    assert.match(html, new RegExp(fixtures.SYNTHETIC_DEF_REV_ALPHA));
    assert.match(html, new RegExp(fixtures.SYNTHETIC_DEF_REV_BETA));
    assert.match(html, new RegExp(fixtures.SYNTHETIC_DEF_REV_GAMMA));
    assert.match(html, /In both drafts/);
    assert.match(html, /Organization only/);
    assert.match(html, /Branch only/);
    assert.match(html, /Proposed effective periods differ/);
    assert.match(html, /Open-ended/);
    assert.match(html, /2027-12-31 23:59:59 UTC/);
    // Ensure zero interactive pricing/approval/checkout controls or computed columns exist
    assert.doesNotMatch(html, /<button/i);
    assert.doesNotMatch(html, /Apply tax|Approve price|Activate price|Checkout|Select winner|Effective price|Total payable/i);
  });

  it('flags differing currencies without converting amounts', () => {
    const branchAltCurrency = {
      ...fixtures.SYNTHETIC_BRANCH_PRICE_DRAFT,
      proposal: {
        ...fixtures.SYNTHETIC_BRANCH_PRICE_DRAFT.proposal,
        currency: 'ALT',
      },
    };
    const html = renderPreview({
      organizationRevision: fixtures.SYNTHETIC_ORGANIZATION_PRICE_DRAFT,
      branchRevision: branchAltCurrency,
    });

    assert.match(html, /Currency codes differ \(SYN vs ALT\)/);
    assert.match(html, /displayed verbatim without conversion/);
    assert.match(html, /125\.5000/);
    assert.match(html, /140\.0050/);
  });

  it('flags scope mismatch when organization slot has branchId or branch slot has null branchId', () => {
    const html = renderPreview({
      organizationRevision: {
        ...fixtures.SYNTHETIC_ORGANIZATION_PRICE_DRAFT,
        branchId: fixtures.SYNTHETIC_BRANCH_ID,
      },
      branchRevision: {
        ...fixtures.SYNTHETIC_BRANCH_PRICE_DRAFT,
        branchId: null,
      },
    });

    assert.match(html, /Scope mismatch: this slot expects branchId = null/);
    assert.match(html, /Scope mismatch: this slot expects a non-null branchId/);
  });

  it('renders malformed decimal values safely as Invalid decimal and handles empty state', () => {
    assert.equal(presentation.formatExactAmountDisplay('12.3400'), '12.3400');
    assert.equal(presentation.formatExactAmountDisplay('1e5'), 'Invalid decimal');
    assert.equal(presentation.formatExactAmountDisplay(null), 'Not proposed');

    const emptyHtml = renderPreview({});
    assert.match(emptyHtml, /No synthetic price draft revisions supplied/);
  });
});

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
import type { EffectiveAccessDecision, EffectiveAccessInspectorProps } from './types';

type PresentationExports = typeof PresentationModule;
interface InspectorExports {
  EffectiveAccessInspector: (props: EffectiveAccessInspectorProps) => ReactType.ReactElement | null;
}

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

function makeDecision(overrides: Partial<EffectiveAccessDecision> = {}): EffectiveAccessDecision {
  return {
    operation: 'result.authorize',
    targetScope: 'BRANCH',
    exercise: 'ALLOW',
    assignment: 'DENY',
    reasonCodes: [],
    sourceRefs: [
      {
        id: 'role-pathologist',
        kind: 'ROLE',
        label: 'Consultant Pathologist',
        scope: 'BRANCH',
        branchName: 'Synthetic North Branch',
      },
    ],
    effectiveBounds: [
      {
        key: 'maxDiscountPercent',
        label: 'Maximum discount limit',
        value: '10',
        unit: '%',
        sourceKind: 'POLICY',
        inheritedFrom: 'Organization default policy',
      },
    ],
    requiredChecks: [
      {
        code: 'CLINICAL_QUALIFICATION',
        label: 'Clinical qualification check',
        status: 'SATISFIED',
        detail: 'Synthetic active qualification fixture.',
      },
    ],
    authorityVersion: 7,
    policyRevision: 'pol-rev-12',
    validUntil: '2099-01-15T12:30:00Z',
    ...overrides,
  };
}

describe('EffectiveAccessInspector synthetic presentation suite', () => {
  let presentation: PresentationExports;
  let inspector: InspectorExports;
  let changes: typeof import('./employee-change-preview');
  let React: typeof ReactType;
  let renderToStaticMarkup: (typeof ReactDomServerType)['renderToStaticMarkup'];

  before(() => {
    const ts = WEB_REQUIRE('typescript') as typeof TsType;
    React = WEB_REQUIRE('react') as typeof ReactType;
    ({ renderToStaticMarkup } = WEB_REQUIRE('react-dom/server') as typeof ReactDomServerType);

    const compileModule = (
      sourceName: string,
      localDeps: Record<string, unknown> = {},
    ): unknown => {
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

    presentation = compileModule('presentation.ts') as PresentationExports;
    changes = compileModule('employee-change-preview.tsx') as typeof changes;
    inspector = compileModule('effective-access-inspector.tsx', {
      './presentation': presentation,
    }) as InspectorExports;
  });

  it('keeps assignment separate from exercise and hides stale or unexplained comparisons', () => {
    const row = { code:'patient.read',current:false,difference:'STAGED_RESTRICTION',
      proposed:{allowed:false,restricted:true,sources:['BRANCH_ROLE'],assignable:['GRANT']} } as const;
    const props={subject:'Fixture',scope:'Synthetic branch',revision:'a',expectedRevision:'a',rows:[row]};
    const render=(input:ReactType.ComponentProps<typeof changes.EmployeeChangePreview>)=>
      renderToStaticMarkup(React.createElement(changes.EmployeeChangePreview,input));
    assert.match(render(props),/Explicit denial/);
    assert.doesNotMatch(render(props),/type="checkbox" disabled/);
    assert.match(render({...props,rows:[{...row,proposed:{...row.proposed,assignable:[]}}]}),/type="checkbox" disabled/);
    assert.doesNotMatch(render({...props,expectedRevision:'b'}),/patient.read/);
    assert.doesNotMatch(render({...props,rows:[{...row,difference:'UNEXPLAINED'}]}),/patient.read/);
  });

  const renderInspector = (props: EffectiveAccessInspectorProps): string =>
    renderToStaticMarkup(React.createElement(inspector.EffectiveAccessInspector, props));

  it('displays separate Can perform and Can assign outcomes without conflating them', () => {
    const html = renderInspector({
      status: 'ready',
      decision: makeDecision({
        exercise: 'NEEDS_CONTEXT',
        assignment: 'ALLOW',
        reasonCodes: ['MANDATE_REQUIRED', 'FRESH_MFA_REQUIRED'],
      }),
      context: {
        organizationName: 'Synthetic Diagnostics Org',
        branchName: 'Synthetic North Branch',
        subjectLabel: 'EMP-104 (Synthetic User)',
      },
    });

    assert.match(html, /Can perform/);
    assert.match(html, /Needs transaction details/);
    assert.match(html, /\(NEEDS_CONTEXT\)/);
    assert.match(html, /Can assign/);
    assert.match(html, /Allowed/);
    assert.match(html, /\(ALLOW\)/);
    assert.match(html, /MANDATE_REQUIRED/);
    assert.match(html, /FRESH_MFA_REQUIRED/);
    assert.match(html, /v7/);
    assert.match(html, /pol-rev-12/);
    assert.match(html, /2099-01-15 12:30:00 UTC/);
  });

  it('hides all previous decision details and derived headers in non-ready states', () => {
    const sensitiveDecision = makeDecision({
      operation: 'secret.operation.code',
      targetScope: 'ORGANIZATION',
      authorityVersion: 42,
      policyRevision: 'rev-secret-99',
      sourceRefs: [
        {
          id: 'grant-secret',
          kind: 'DIRECT_GRANT',
          label: 'Sensitive Temporary Grant',
          scope: 'ORGANIZATION',
          branchName: 'Hidden Branch',
        },
      ],
    });

    for (const status of ['idle', 'loading', 'error', 'stale'] as const) {
      const html = renderInspector({
        status,
        decision: sensitiveDecision,
        error: { status: 403, code: 'ACCESS_DENIED', message: 'internal stack trace leak' },
        context: {
          organizationName: 'Synthetic Diagnostics Org',
          subjectLabel: 'EMP-201',
        },
      });

      assert.doesNotMatch(html, /secret\.operation\.code/, `operation leaked in ${status} state`);
      assert.doesNotMatch(html, /v42/, `authorityVersion leaked in ${status} state`);
      assert.doesNotMatch(html, /rev-secret-99/, `policyRevision leaked in ${status} state`);
      assert.doesNotMatch(html, /Sensitive Temporary Grant/, `source label leaked in ${status} state`);
      assert.doesNotMatch(html, /Can perform/, `outcome cards rendered in ${status} state`);
      assert.doesNotMatch(html, /Target scope/, `derived header leaked in ${status} state`);
    }

    const unavailableHtml = renderInspector({
      status: 'ready',
      decision: null,
      context: {
        organizationName: 'Synthetic Diagnostics Org',
        subjectLabel: 'EMP-201',
      },
    });
    assert.match(unavailableHtml, /Unavailable — decision data is incomplete or invalid/);
    assert.doesNotMatch(unavailableHtml, /Can perform/);
  });

  it('hides already-expired decisions and treats malformed validUntil timestamps as unavailable', () => {
    const pastIso = '2020-01-01T00:00:00Z';
    assert.equal(
      presentation.resolveInspectorViewState({
        status: 'ready',
        decision: makeDecision({ validUntil: pastIso }),
        nowMs: Date.parse('2026-06-01T00:00:00Z'),
      }),
      'expired',
    );

    const expiredHtml = renderInspector({
      status: 'ready',
      decision: makeDecision({ validUntil: pastIso, operation: 'billing.refund.approve' }),
    });
    assert.match(expiredHtml, /Unavailable — effective-access projection has expired/);
    assert.doesNotMatch(expiredHtml, /billing\.refund\.approve/);
    assert.doesNotMatch(expiredHtml, /Can perform/);

    for (const badTimestamp of ['', '   ', 'not-a-timestamp', '2026-02-30T10:00:00Z', '2026-06-01 10:00:00']) {
      const parsed = presentation.parseServerTimestamp(badTimestamp);
      assert.equal(parsed.supplied, true);
      assert.equal(parsed.valid, false);
      assert.equal(parsed.formatted, 'Unavailable');

      assert.equal(
        presentation.resolveInspectorViewState({
          status: 'ready',
          decision: makeDecision({ validUntil: badTimestamp }),
          nowMs: Date.parse('2026-06-01T00:00:00Z'),
        }),
        'unavailable',
      );
    }

    const malformedHtml = renderInspector({
      status: 'ready',
      decision: makeDecision({ validUntil: '2026-02-30T10:00:00Z', operation: 'billing.refund.approve' }),
    });
    assert.match(malformedHtml, /Unavailable — decision data is incomplete or invalid/);
    assert.doesNotMatch(malformedHtml, /billing\.refund\.approve/);
    assert.doesNotMatch(malformedHtml, /Can perform/);
  });

  it('marks decisions stale when expectedAuthorityVersion or expectedPolicyRevision mismatches', () => {
    const decision = makeDecision({
      authorityVersion: 10,
      policyRevision: 'pol-5',
    });

    assert.equal(
      presentation.resolveInspectorViewState({
        status: 'ready',
        decision,
        expectedAuthorityVersion: 11,
        expectedPolicyRevision: 'pol-5',
        nowMs: Date.parse('2026-06-01T00:00:00Z'),
      }),
      'stale',
    );

    assert.equal(
      presentation.resolveInspectorViewState({
        status: 'ready',
        decision,
        expectedAuthorityVersion: 10,
        expectedPolicyRevision: 'pol-6',
        nowMs: Date.parse('2026-06-01T00:00:00Z'),
      }),
      'stale',
    );

    const staleByPolicyHtml = renderInspector({
      status: 'ready',
      decision,
      expectedAuthorityVersion: 10,
      expectedPolicyRevision: 'pol-6',
    });
    assert.match(staleByPolicyHtml, /Unavailable — authority state or policy revision changed/);
    assert.doesNotMatch(staleByPolicyHtml, /Can perform/);
    assert.doesNotMatch(staleByPolicyHtml, /result\.authorize/);
  });

  it('never displays arbitrary backend error.message content', () => {
    const leakedMessage = 'SQLSTATE 42P01 relation hidden_internal_table does not exist at offset 99';
    const summary = presentation.formatErrorSummary({
      status: 500,
      code: 'UNKNOWN_INTERNAL_CODE',
      message: leakedMessage,
    });

    assert.doesNotMatch(summary, /SQLSTATE|hidden_internal_table/);
    assert.equal(summary, 'Unable to retrieve the server effective-access decision. Try again.');

    const html = renderInspector({
      status: 'error',
      error: {
        status: 409,
        code: 'CONFLICT',
        message: leakedMessage,
      },
      onRefresh: () => undefined,
    });

    assert.doesNotMatch(html, /SQLSTATE|hidden_internal_table/);
    assert.match(html, /Authority state or context revision changed/);
    assert.match(html, /Retry inspection/);
  });

  it('redacts all hidden source metadata when a source entry is redacted', () => {
    const html = renderInspector({
      status: 'ready',
      decision: makeDecision({
        sourceRefs: [
          {
            id: 'secret-mandate-id-77',
            kind: 'MANDATE',
            label: 'Confidential HR Restriction',
            scope: 'ORGANIZATION',
            branchName: 'Restricted Central Branch',
            redacted: true,
            validUntil: '2099-12-31T23:59:59Z',
          },
          {
            id: 'secret-blank-label-id',
            kind: 'DIRECT_GRANT',
            label: '   ',
            scope: 'BRANCH',
            branchName: 'Hidden Downtown Branch',
            validUntil: '2099-12-30T00:00:00Z',
          },
        ],
      }),
    });

    assert.match(html, /Redacted source/);
    assert.match(html, /Insufficient inspection scope to display source details/);
    assert.doesNotMatch(html, /secret-mandate-id-77/);
    assert.doesNotMatch(html, /Confidential HR Restriction/);
    assert.doesNotMatch(html, /Restricted Central Branch/);
    assert.doesNotMatch(html, /Delegation mandate/);
    assert.doesNotMatch(html, /2099-12-31/);
    assert.doesNotMatch(html, /Hidden Downtown Branch/);
    assert.doesNotMatch(html, /2099-12-30/);
  });

  it('includes accessible loading, empty, and keyboard-focusable bounds attributes', () => {
    const loadingHtml = renderInspector({ status: 'loading' });
    assert.match(loadingHtml, /role="status"/);
    assert.match(loadingHtml, /aria-live="polite"/);
    assert.match(loadingHtml, /aria-busy="true"/);

    const idleHtml = renderInspector({ status: 'idle' });
    assert.match(idleHtml, /No effective-access decision loaded/);

    const readyHtml = renderInspector({
      status: 'ready',
      decision: makeDecision({
        effectiveBounds: [
          { key: 'blankBound', value: '   ', inheritedFrom: null },
        ],
      }),
    });
    assert.match(readyHtml, /tabindex="0"|tabIndex="0"/);
    assert.match(readyHtml, /Unavailable/);
    assert.match(readyHtml, /Not inherited/);
  });
});

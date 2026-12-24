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
import type * as FixturesModule from './synthetic-fixtures';
import type { PackageMasterWorkspaceProps } from './package-master-workspace';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

describe('PackageMasterWorkspace isolated suite', () => {
  let logic: typeof LogicModule;
  let fixtures: typeof FixturesModule;
  let component: { PackageMasterWorkspace: (props: PackageMasterWorkspaceProps) => ReactType.ReactElement | null };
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
    fixtures = compileModule('synthetic-fixtures.ts') as typeof FixturesModule;
    component = compileModule('package-master-workspace.tsx', { './logic': logic }) as typeof component;
  });

  it('prevents duplicate revisions and duplicate test identities, computes diffs, and flags overlaps', () => {
    assert.match(logic.validateUniqueTestEntries([]) ?? '', /at least one test/);
    assert.equal(logic.validateUniqueTestEntries([fixtures.SYNTHETIC_TEST_A, fixtures.SYNTHETIC_TEST_B]), null);
    assert.match(
      logic.validateUniqueTestEntries([fixtures.SYNTHETIC_TEST_A, fixtures.SYNTHETIC_TEST_A]) ?? '',
      /Duplicate test revision/,
    );
    assert.match(
      logic.validateUniqueTestEntries([fixtures.SYNTHETIC_TEST_A, fixtures.SYNTHETIC_TEST_A_V2]) ?? '',
      /multiple revisions of the same test/,
    );

    assert.equal(logic.packageFormSchema.safeParse({
      kind: 'PACKAGE',
      code: 'pkg_basic',
      name: 'Synthetic Bundle',
      description: '',
      reason: 'Initial',
      proposedAmount: '250.0050',
      proposedCurrency: 'SYN',
    }).success, true);

    assert.equal(logic.packageFormSchema.safeParse({
      kind: 'PACKAGE',
      code: 'BAD CODE!',
      name: 'Bad',
      description: '',
      reason: 'Initial',
      proposedAmount: '1e2',
      proposedCurrency: 'SYN',
    }).success, false);

    const diffs = logic.diffPackageComponents(
      [fixtures.SYNTHETIC_TEST_A, fixtures.SYNTHETIC_TEST_B],
      [fixtures.SYNTHETIC_TEST_A_V2, fixtures.SYNTHETIC_TEST_C],
    );
    assert.deepEqual(
      diffs.map(d => [d.testCode, d.change]),
      [['SYN_A', 'REVISION_CHANGED'], ['SYN_C', 'ADDED'], ['SYN_B', 'REMOVED']],
    );

    const overlaps = logic.detectPackageOverlaps(
      [fixtures.SYNTHETIC_TEST_A, fixtures.SYNTHETIC_TEST_C],
      [{ code: 'SYN_PKG_1', testIds: [fixtures.SYNTHETIC_TEST_A.testId] }],
    );
    assert.deepEqual(overlaps, [{ testCode: 'SYN_A', sharedWith: ['SYN_PKG_1'] }]);
  });

  it('renders isolated draft banner, package rows, and omits live activation controls', () => {
    const html = renderToStaticMarkup(React.createElement(component.PackageMasterWorkspace, {
      organizationName: 'Synthetic Lab',
      canEdit: true,
      availableTests: fixtures.SYNTHETIC_AVAILABLE_TESTS,
      packages: fixtures.SYNTHETIC_PACKAGE_SUMMARIES,
      history: fixtures.SYNTHETIC_PACKAGE_HISTORY,
      selectedGroupId: fixtures.SYNTHETIC_PACKAGE_SUMMARIES[0].groupId,
    }));
    assert.match(html, /Isolated draft preview — proposed package prices are draft metadata only/);
    assert.match(html, /SYN_PKG_1/);
    assert.match(html, /New package or profile/);
    assert.doesNotMatch(html, /Activate package|Publish package|Checkout|Add to order/i);
  });
});

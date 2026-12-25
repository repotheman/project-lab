import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type * as TsType from 'typescript';
import type * as AccessApiModule from './access-api';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

describe('Centralized Access Management (D-7) & decimal contracts', () => {
  let api: typeof AccessApiModule;

  before(() => {
    const ts = WEB_REQUIRE('typescript') as typeof TsType;
    const compileModule = (sourcePath: string, localDeps: Record<string, unknown> = {}): unknown => {
      const source = fs.readFileSync(sourcePath, 'utf8');
      const result = ts.transpileModule(source, {
        fileName: sourcePath,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      });
      const mod: { exports: unknown } = { exports: {} };
      const localRequire = (id: string) => (id in localDeps ? localDeps[id] : WEB_REQUIRE(id));
      const wrapper = vm.runInThisContext(
        `(function(exports, require, module, __filename, __dirname) {\n${result.outputText}\n})`,
        { filename: sourcePath },
      ) as (...args: unknown[]) => void;
      wrapper(mod.exports, localRequire, mod, sourcePath, path.dirname(sourcePath));
      return mod.exports;
    };
    api = compileModule(path.join(FEATURE_DIR, 'access-api.ts')) as typeof AccessApiModule;
  });

  it('groups permissions by module and translates stable D-7 error codes cleanly', () => {
    const grouped = api.groupByModule([
      { module: 'patient', code: 'patient.read' },
      { module: 'catalog', code: 'price.read' },
      { module: 'patient', code: 'patient.create' },
    ]);
    assert.deepEqual(grouped.map(([mod]) => mod), ['catalog', 'patient']);
    assert.equal(grouped[1][1].length, 2);
    assert.match(api.formatAccessError(new api.AccessApiError(403, 'SELF_TARGET_FORBIDDEN')), /Self-escalation/);
    assert.match(api.formatAccessError(new api.AccessApiError(403, 'FRESH_MFA_REQUIRED')), /TOTP/);
    assert.match(api.formatAccessError(new api.AccessApiError(403, 'ASSIGNMENT_SCOPE_REQUIRED')), /bounded assignment authority/);
    assert.match(api.formatAccessError(new api.AccessApiError(403, 'PROTECTED_WORKFLOW_REQUIRED')), /protected/i);
    assert.match(api.formatAccessError(new api.AccessApiError(409, 'LAST_EFFECTIVE_ADMIN')), /last effective administrator/);
  });

  it('enforces string-only exact decimal contracts across all commercial API clients', () => {
    const ts = WEB_REQUIRE('typescript') as typeof TsType;
    const priceApiPath = path.resolve(FEATURE_DIR, '../price-draft-preview/api.ts');
    const decimalPath = path.resolve(FEATURE_DIR, '../catalog/drafts/decimal.ts');
    const transpile = (file: string, deps: Record<string, unknown> = {}) => {
      const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      }).outputText;
      const mod: { exports: unknown } = { exports: {} };
      const localRequire = (id: string) => (id in deps ? deps[id] : WEB_REQUIRE(id));
      (vm.runInThisContext(`(function(exports, require, module){\n${code}\n})`, { filename: file }) as (...args: unknown[]) => void)(
        mod.exports, localRequire, mod,
      );
      return mod.exports;
    };
    const decimal = transpile(decimalPath);
    const priceApi = transpile(priceApiPath, { '@/features/catalog/drafts/decimal': decimal }) as {
      exactDecimalString: { safeParse: (v: unknown) => { success: boolean } };
    };
    assert.equal(priceApi.exactDecimalString.safeParse('15.00').success, true);
    assert.equal(priceApi.exactDecimalString.safeParse('0.0000001').success, true);
    assert.equal(priceApi.exactDecimalString.safeParse('12345678901234567890.0050').success, true);
    assert.equal(priceApi.exactDecimalString.safeParse(15).success, false);
    assert.equal(priceApi.exactDecimalString.safeParse(15.5).success, false);
    assert.equal(priceApi.exactDecimalString.safeParse('1e-7').success, false);
    assert.equal(priceApi.exactDecimalString.safeParse('-1.00').success, false);

    for (const rel of ['../price-draft-preview/api.ts', '../discount-draft-preview/api.ts', '../package-draft-preview/api.ts']) {
      const src = fs.readFileSync(path.resolve(FEATURE_DIR, rel), 'utf8');
      assert.doesNotMatch(src, /z\.union\(\[z\.string\(\),\s*z\.number\(\)\]\)/);
    }
  });
});

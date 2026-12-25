import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type * as TsType from 'typescript';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(DIR, '../../../../package.json'));

function loadTs(fileName: string, deps: Record<string, unknown> = {}): Record<string, unknown> {
  const ts = WEB_REQUIRE('typescript') as typeof TsType;
  const fullPath = path.join(DIR, fileName);
  const src = fs.readFileSync(fullPath, 'utf8');
  const out = ts.transpileModule(src, {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const mod = { exports: {} as Record<string, unknown> };
  const req = (spec: string) => (spec in deps ? deps[spec] : WEB_REQUIRE(spec));
  const fn = vm.runInThisContext(
    `(function(exports, require, module, __filename, __dirname) {\n${out.outputText}\n})`,
    { filename: fullPath },
  ) as (e: unknown, r: (s: string) => unknown, m: { exports: Record<string, unknown> }, f: string, d: string) => void;
  fn(mod.exports, req, mod, fullPath, DIR);
  return mod.exports;
}

test('reference range and container schemas validate exact decimal strings and impact metadata', () => {
  const decimal = loadTs('decimal.ts');
  const schema = loadTs('schema.ts', { './decimal': decimal });
  const api = loadTs('api.ts', { './decimal': decimal, './schema': schema });
  const paramApi = loadTs('parameter-api.ts', { './api': api, './decimal': decimal, './schema': schema });
  const refApi = loadTs('reference-api.ts', { './parameter-api': paramApi }) as {
    referenceRevisionSchema: { parse: (v: unknown) => { definition: { ranges: Array<{ lower: string | null }> } } };
    referenceImpactSchema: { parse: (v: unknown) => { parameters: Array<{ needsAdoption: boolean }> } };
    referenceComparisonSchema: { parse: (v: unknown) => { changes: unknown[] } };
  };
  const cntApi = loadTs('container-api.ts', { './parameter-api': paramApi }) as {
    containerRevisionSchema: { parse: (v: unknown) => { definition: { nominalCapacity?: string | null } } };
    containerUsageSchema: { parse: (v: unknown) => { latestRevision: number } };
    containerComparisonSchema: { parse: (v: unknown) => { changes: Array<{ field: string }> } };
  };

  const ref = refApi.referenceRevisionSchema.parse({
    id: '11111111-1111-4111-8111-111111111111',
    referenceId: '22222222-2222-4222-8222-222222222222',
    code: 'REF_SYN',
    revision: 1,
    reason: 'Synthetic initial range',
    definition: {
      name: 'Synthetic adult',
      description: 'Draft only',
      parameterKind: 'NUMERIC',
      unit: { code: 'u', label: 'Synthetic unit' },
      options: [],
      ranges: [{
        criteria: 'Adult',
        display: '10.0000 to 20.0000',
        lower: '10.0000',
        includeLower: true,
        upper: '20.0000',
        includeUpper: true,
        purpose: 'REFERENCE',
        applicability: { sex: 'ALL', ageUnit: 'YEARS', minAge: '18', maxAge: '99' },
        criticalReviewNote: null,
        qualitativeValue: null,
      }],
    },
    createdAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(ref.definition.ranges[0].lower, '10.0000');

  const impact = refApi.referenceImpactSchema.parse({
    referenceId: '22222222-2222-4222-8222-222222222222',
    code: 'REF_SYN',
    latestRevision: 2,
    latestRevisionId: '33333333-3333-4333-8333-333333333333',
    parameters: [{
      parameterId: '44444444-4444-4444-8444-444444444444',
      parameterRevisionId: '55555555-5555-4555-8555-555555555555',
      code: 'P_SYN',
      label: 'Synthetic',
      parameterRevision: 1,
      pinnedReferenceRevision: 1,
      latestReferenceRevision: 2,
      needsAdoption: true,
    }],
    tests: [],
    profiles: [],
  });
  assert.equal(impact.parameters[0].needsAdoption, true);

  const cmp = refApi.referenceComparisonSchema.parse({
    referenceId: '22222222-2222-4222-8222-222222222222',
    code: 'REF_SYN',
    fromRevision: 1,
    toRevision: 2,
    changes: [{ field: 'range[1]', previousValue: '10..20', nextValue: '10..25', change: 'CHANGED' }],
  });
  assert.equal(cmp.changes.length, 1);

  const cnt = cntApi.containerRevisionSchema.parse({
    id: '66666666-6666-4666-8666-666666666666',
    containerId: '77777777-7777-4777-8777-777777777777',
    code: 'CNT_SYN',
    revision: 1,
    reason: 'Initial',
    definition: { name: 'Synthetic container', nominalCapacity: '4.50', capacityUnit: 'mL' },
    createdAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(cnt.definition.nominalCapacity, '4.50');

  const usage = cntApi.containerUsageSchema.parse({
    containerId: '77777777-7777-4777-8777-777777777777',
    code: 'CNT_SYN',
    latestRevision: 2,
    latestRevisionId: '88888888-8888-4888-8888-888888888888',
    specimens: [],
    tests: [],
  });
  assert.equal(usage.latestRevision, 2);

  const cntCmp = cntApi.containerComparisonSchema.parse({
    containerId: '77777777-7777-4777-8777-777777777777',
    code: 'CNT_SYN',
    fromRevision: 1,
    toRevision: 2,
    changes: [{ field: 'name', previousValue: 'V1', nextValue: 'V2', change: 'CHANGED' }],
  });
  assert.equal(cntCmp.changes[0].field, 'name');

  const clinicalSchema = schema.clinicalDraftResponseSchema as {
    parse: (v: unknown) => { pinSummary?: { parameters: Array<{ hasNewerRevision: boolean }> } };
  };
  const draft = clinicalSchema.parse({
    id: '11111111-1111-4111-8111-111111111111',
    testId: '22222222-2222-4222-8222-222222222222',
    revision: 1,
    reason: 'Initial',
    definition: {
      name: 'Synthetic Panel',
      department: '33333333-3333-4333-8333-333333333333',
      parameters: [],
      specimens: [],
      turnaroundReviewNote: null,
    },
    createdAt: '2026-01-01T00:00:00Z',
    pinSummary: {
      parameters: [{
        key: 'P1',
        sourceId: '44444444-4444-4444-8444-444444444444',
        code: 'P1',
        pinnedRevisionId: '55555555-5555-4555-8555-555555555555',
        pinnedRevision: 1,
        latestRevisionId: '66666666-6666-4666-8666-666666666666',
        latestRevision: 2,
        hasNewerRevision: true,
      }],
      references: [],
      specimens: [],
      containers: [],
    },
  });
  assert.equal(draft.pinSummary?.parameters[0].hasNewerRevision, true);
});

test('reference-master and container-master never hardcode synthetic fixture dates', () => {
  for (const file of ['reference-master.tsx', 'container-master.tsx']) {
    const src = fs.readFileSync(path.join(DIR, file), 'utf8');
    assert.ok(!/202[6-9]-\d{2}-\d{2}/.test(src), `${file} should not hardcode fixture dates`);
  }
});

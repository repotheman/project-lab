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
import type * as DecimalModule from './decimal';
import type * as SchemaModule from './schema';
import type * as SnapshotModule from './draft-snapshot-view';
import type { ClinicalDraftEditorProps } from './clinical-draft-editor';
import type { ClinicalDraftRecord } from './types';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../../package.json'));

const SYNTHETIC_DEPT_ID = '00000000-0000-4000-8000-000000000010';
const SYNTHETIC_TEST_ID = '00000000-0000-4000-8000-000000000020';
const SYNTHETIC_REVISION = '00000000-0000-4000-8000-000000000030';

interface EditorExports {
  ClinicalDraftEditor: (props: ClinicalDraftEditorProps) => ReactType.ReactElement | null;
}

describe('Clinical drafts isolated unit and SSR suite', () => {
  let decimal: typeof DecimalModule;
  let schema: typeof SchemaModule;
  let snapshot: typeof SnapshotModule;
  let editor: EditorExports;
  let React: typeof ReactType;
  let ReactQuery: typeof import('@tanstack/react-query');
  let renderToStaticMarkup: (typeof ReactDomServerType)['renderToStaticMarkup'];

  before(() => {
    const ts = WEB_REQUIRE('typescript') as typeof TsType;
    React = WEB_REQUIRE('react') as typeof ReactType;
    ReactQuery = WEB_REQUIRE('@tanstack/react-query') as typeof import('@tanstack/react-query');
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

    decimal = compileModule('decimal.ts') as typeof DecimalModule;
    schema = compileModule('schema.ts', { './decimal': decimal }) as typeof SchemaModule;
    const apiMod = compileModule('api.ts', { './decimal': decimal, './schema': schema });
    const parameterApi = compileModule('parameter-api.ts', { './api': apiMod, './decimal': decimal, './schema': schema });
    const specimenApi = compileModule('specimen-api.ts', { './parameter-api': parameterApi, './schema': schema });
    const containerApi = compileModule('container-api.ts', { './parameter-api': parameterApi });
    snapshot = compileModule('draft-snapshot-view.tsx') as typeof SnapshotModule;
    const paramEditor = compileModule('parameter-editor.tsx', { './schema': schema });
    const formulaPreview = compileModule('formula-preview.tsx');
    editor = compileModule('clinical-draft-editor.tsx', {
      './api': apiMod,
      './draft-snapshot-view': snapshot,
      './parameter-editor': paramEditor,
      './parameter-api': parameterApi,
      './specimen-api': specimenApi,
      './container-api': containerApi,
      './formula-preview': formulaPreview,
      './schema': schema,
    }) as EditorExports;
  });

  const renderWithClient = (props: ClinicalDraftEditorProps): string => {
    const queryClient = new ReactQuery.QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    return renderToStaticMarkup(
      React.createElement(
        ReactQuery.QueryClientProvider,
        { client: queryClient },
        React.createElement(editor.ClinicalDraftEditor, props),
      ),
    );
  };

  it('compares plain decimals exactly without IEEE-754 floating-point loss', () => {
    assert.equal(decimal.isPlainDecimal('12345678901234567890.0050'), true);
    assert.equal(decimal.isPlainDecimal('-0.001'), true);
    assert.equal(decimal.isPlainDecimal('1e5'), false);
    assert.equal(decimal.isPlainDecimal('NaN'), false);
    assert.equal(decimal.isPlainDecimal('1.2.3'), false);
    assert.equal(decimal.isPlainDecimal('.5'), false);

    assert.equal(
      decimal.comparePlainDecimals('12345678901234567890.0050', '12345678901234567890.0051'),
      -1,
    );
    assert.equal(decimal.comparePlainDecimals('10.500', '10.5'), 0);
    assert.equal(decimal.comparePlainDecimals('-0.0', '0'), 0);
    assert.equal(decimal.comparePlainDecimals('-2.5', '-2.5001'), 1);
  });

  it('preserves high-precision JSON numbers for decimal fields without mutating strings', () => {
    const raw =
      '{"reason":"note containing \\"lower\\": 1.23","lower":12345678901234567890.0050,"upper":null,"other":12}';
    const parsed = decimal.parseJsonPreservingDecimalFields(raw, new Set(['lower', 'upper'])) as Record<
      string,
      unknown
    >;
    assert.equal(parsed.lower, '12345678901234567890.0050');
    assert.equal(parsed.upper, null);
    assert.equal(parsed.other, 12);
    assert.equal(parsed.reason, 'note containing "lower": 1.23');
  });

  it('validates clinical draft structure and preserves exact decimal strings in payload', () => {
    const blank = schema.blankDraftForm({ name: 'Synthetic Test', departmentId: SYNTHETIC_DEPT_ID });
    assert.equal(blank.parameters.length, 0);
    assert.equal(blank.specimens.length, 0);
    assert.equal(blank.turnaroundReviewNote, '');

    const valid = schema.clinicalDraftFormSchema.safeParse({
      reason: 'Synthetic initial configuration',
      name: 'Synthetic Test',
      department: SYNTHETIC_DEPT_ID,
      parameters: [
        {
          code: ' p_one ',
          label: 'Synthetic numeric param',
          kind: 'NUMERIC',
          unitEnabled: true,
          unitCode: 'syn',
          unitLabel: 'Synthetic unit',
          options: [],
          ranges: [
            {
              criteria: 'Synthetic group',
              display: 'Fixture display',
              lower: '10000000000000000000.000100',
              includeLower: 'true',
              upper: '10000000000000000000.000100',
              includeUpper: 'true',
              criticalReviewNote: '',
            },
          ],
        },
        {
          code: 'P_TWO',
          label: 'Synthetic qualitative param',
          kind: 'QUALITATIVE',
          unitEnabled: false,
          unitCode: '',
          unitLabel: '',
          options: [{ value: 'Option A' }, { value: 'Option B' }],
          ranges: [],
        },
      ],
      specimens: [{ material: 'Synthetic matrix', instructions: 'Draft note' }],
      turnaroundReviewNote: '',
    });

    assert.equal(valid.success, true);
    if (valid.success) {
      const payload = schema.toCreateDraftPayload(0, valid.data);
      assert.equal(payload.expectedRevision, 0);
      assert.equal(payload.definition.parameters[0].code, 'P_ONE');
      assert.equal(payload.definition.parameters[0].ranges[0].lower, '10000000000000000000.000100');
      assert.equal(payload.definition.parameters[0].ranges[0].includeLower, true);
      assert.equal(payload.definition.parameters[0].ranges[0].criticalReviewNote, null);
      assert.deepEqual(payload.definition.parameters[1].options, ['Option A', 'Option B']);
      assert.equal(payload.definition.turnaroundReviewNote, null);
    }

    // Reject missing explicit boundary inclusion flag
    const missingFlag = schema.clinicalDraftFormSchema.safeParse({
      ...blank,
      reason: 'Missing flag check',
      parameters: [
        {
          code: 'A',
          label: 'Param',
          kind: 'NUMERIC',
          unitEnabled: false,
          unitCode: '',
          unitLabel: '',
          options: [],
          ranges: [
            {
              criteria: 'c',
              display: 'd',
              lower: '1.0',
              includeLower: '',
              upper: '',
              includeUpper: '',
              criticalReviewNote: '',
            },
          ],
        },
      ],
    });
    assert.equal(missingFlag.success, false);

    // Reject empty point interval when exclusive
    const emptyPoint = schema.clinicalDraftFormSchema.safeParse({
      ...blank,
      reason: 'Empty point interval',
      parameters: [
        {
          code: 'A',
          label: 'Param',
          kind: 'NUMERIC',
          unitEnabled: false,
          unitCode: '',
          unitLabel: '',
          options: [],
          ranges: [
            {
              criteria: 'c',
              display: 'd',
              lower: '5.00',
              includeLower: 'false',
              upper: '5',
              includeUpper: 'true',
              criticalReviewNote: '',
            },
          ],
        },
      ],
    });
    assert.equal(emptyPoint.success, false);

    // Reject duplicate parameter codes after normalization
    const dupCodes = schema.clinicalDraftFormSchema.safeParse({
      ...blank,
      reason: 'Dup code',
      parameters: [
        { ...schema.emptyParameter(), code: 'abc', label: 'First' },
        { ...schema.emptyParameter(), code: ' ABC ', label: 'Second' },
      ],
    });
    assert.equal(dupCodes.success, false);

    // Reject duplicate qualitative options and numeric bounds on descriptive parameter
    const badQual = schema.clinicalDraftFormSchema.safeParse({
      ...blank,
      reason: 'Dup options',
      parameters: [
        {
          ...schema.emptyParameter(),
          code: 'Q1',
          label: 'Qual',
          kind: 'QUALITATIVE',
          options: [{ value: 'Yes' }, { value: ' Yes ' }],
        },
      ],
    });
    assert.equal(badQual.success, false);

    const boundsOnDesc = schema.clinicalDraftFormSchema.safeParse({
      ...blank,
      reason: 'Bad descriptive range',
      parameters: [
        {
          ...schema.emptyParameter(),
          code: 'D1',
          label: 'Desc',
          kind: 'DESCRIPTIVE',
          ranges: [
            {
              criteria: 'c',
              display: 'd',
              lower: '1',
              includeLower: 'true',
              upper: '',
              includeUpper: '',
              criticalReviewNote: '',
            },
          ],
        },
      ],
    });
    assert.equal(boundsOnDesc.success, false);
  });

  it('renders unmistakable draft banner for dual org grant on inactive test and excludes forbidden controls', () => {
    const html = renderWithClient({
      revision: SYNTHETIC_REVISION,
      organizationPermissions: ['catalog.read', 'catalog.manage'],
      test: {
        id: SYNTHETIC_TEST_ID,
        code: 'SYN_PANEL',
        name: 'Synthetic Panel',
        departmentId: SYNTHETIC_DEPT_ID,
        active: false,
        version: 1,
      },
      departments: [{ id: SYNTHETIC_DEPT_ID, code: 'SYN', name: 'Synthetic Dept', active: true }],
      onClose: () => undefined,
    });

    assert.match(html, /Draft — unavailable for clinical use/);
    assert.match(html, /SYN_PANEL/);
    assert.match(html, /Save new draft revision/);
    assert.doesNotMatch(html, /Approve draft|Publish test|Activate test|Submit for review|Price list/i);
  });

  it('denies editor when missing either explicit org grant or when test is active', () => {
    const missingRead = renderWithClient({
      revision: SYNTHETIC_REVISION,
      organizationPermissions: ['catalog.manage'],
      test: {
        id: SYNTHETIC_TEST_ID,
        code: 'SYN_PANEL',
        name: 'Synthetic Panel',
        departmentId: SYNTHETIC_DEPT_ID,
        active: false,
        version: 1,
      },
      departments: [],
      onClose: () => undefined,
    });
    assert.match(missingRead, /Clinical draft access denied/);
    assert.doesNotMatch(missingRead, /Save new draft revision/);

    const activeTest = renderWithClient({
      revision: SYNTHETIC_REVISION,
      organizationPermissions: ['catalog.read', 'catalog.manage'],
      test: {
        id: SYNTHETIC_TEST_ID,
        code: 'SYN_ACTIVE',
        name: 'Synthetic Active Test',
        departmentId: SYNTHETIC_DEPT_ID,
        active: true,
        version: 2,
      },
      departments: [],
      onClose: () => undefined,
    });
    assert.match(activeTest, /only for inactive test definitions/);
    assert.doesNotMatch(activeTest, /Save new draft revision/);
  });

  it('renders immutable snapshot boundaries verbatim without evaluation', () => {
    const record: ClinicalDraftRecord = {
      id: '00000000-0000-4000-8000-000000000099',
      testId: SYNTHETIC_TEST_ID,
      revision: 3,
      reason: 'Snapshot render check',
      createdAt: '2026-12-20T08:00:00Z',
      definition: {
        name: 'Synthetic Panel',
        department: SYNTHETIC_DEPT_ID,
        parameters: [
          {
            code: 'NUM_A',
            label: 'Numeric fixture',
            kind: 'NUMERIC',
            unit: { code: 'u', label: 'Synthetic Unit' },
            options: [],
            ranges: [
              {
                purpose: 'CRITICAL',
                applicability: { sex: 'fixture', minAge: '3', maxAge: '9', ageUnit: 'MONTHS' },
                criteria: 'Synthetic cohort',
                display: 'Draft text',
                lower: '1.230000',
                includeLower: false,
                upper: '9.8765432100',
                includeUpper: true,
                criticalReviewNote: 'Review note only',
              },
            ],
          },
        ],
        specimens: [{ material: 'Synthetic fluid', instructions: 'Draft handling' }],
        timing: { startEvent: 'Fixture A', endEvent: 'Fixture B', minutes: '15' },
        turnaroundReviewNote: 'Unreviewed note',
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(snapshot.DraftSnapshotView, {
        record,
        departments: [{ id: SYNTHETIC_DEPT_ID, code: 'SYN', name: 'Synthetic Dept', active: true }],
        onClose: () => undefined,
        onCopy: () => undefined,
        copyDisabled: true,
      }),
    );

    assert.match(html, /Revision #3 \(immutable snapshot\)/);
    assert.match(html, /Draft — unavailable for clinical use/);
    assert.match(html, /1\.230000 \(exclusive\)/);
    assert.match(html, /9\.8765432100 \(inclusive\)/);
    assert.match(html, /2026-12-20 08:00:00 UTC/);
    assert.match(html, /3 to 9 MONTHS/);
    assert.match(html, /15 minutes/);
    const copy = structuredClone(record);
    copy.definition.specimens[0].container = 'Synthetic vial';
    copy.definition.specimens[0].quantity = '1.2500';
    copy.definition.specimens[0].quantityUnit = 'fixture';
    copy.definition.shortName = 'Demo';
    copy.definition.reportLabel = 'Synthetic title';
    copy.definition.parameters.push({ ...copy.definition.parameters[0], code: 'NUM_B', formula: '[NUM_A]', ranges: [] });
    const form = schema.fromDraftRecord(schema.clinicalDraftResponseSchema.parse(copy));
    form.reason = 'Round trip';
    const payload = schema.toCreateDraftPayload(3, schema.clinicalDraftFormSchema.parse(form));
    assert.deepEqual(payload.definition, copy.definition);
    assert.equal(schema.clinicalDraftFormSchema.safeParse({...form,specimens:[{...form.specimens[0],quantity:'0'}]}).success,false);
    assert.equal(schema.clinicalDraftFormSchema.safeParse({...form,specimens:[{...form.specimens[0],quantityUnit:''}]}).success,false);
    form.parameters[1].unitEnabled = false;
    assert.equal(schema.clinicalDraftFormSchema.safeParse(form).success, false);
    form.parameters[1].unitEnabled = true;
    assert.equal(schema.clinicalDraftFormSchema.safeParse({ ...form, minutes: '0' }).success, false);
    form.parameters[0].ranges[0].minAge = '10';
    assert.equal(schema.clinicalDraftFormSchema.safeParse(form).success, false);
    assert.match(html, /Comparison unavailable/);
    const compare = (previous: ClinicalDraftRecord) => renderToStaticMarkup(
      React.createElement(snapshot.DraftSnapshotView, { record, previous, departments: [], onClose: () => undefined }),
    );
    const previous = structuredClone(record);
    previous.revision = 2;
    assert.match(compare(previous), /No configuration changes/);
    previous.definition.parameters[0].ranges[0].lower = '1.2300000000000000001';
    previous.definition.parameters[0].unit = null;
    previous.definition.parameters.push({ ...previous.definition.parameters[0], code: 'OLD' });
    assert.match(compare(previous), /NUM_A changed unit, ranges or review notes/);
    assert.match(compare(previous), /Removed parameter OLD/);
    assert.doesNotMatch(compare({ ...previous, testId: 'another-test' }), /Removed parameter OLD/);
    assert.match(compare({ ...previous, revision: 1 }), /Comparison unavailable/);
    assert.equal(record.definition.parameters[0].ranges[0].lower, '1.230000');
    assert.match(html, /<button[^>]*disabled=""[^>]*>Copy into new draft<\/button>/);
  });
});

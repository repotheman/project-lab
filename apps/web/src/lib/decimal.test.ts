import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadDecimalModule() {
  const filePath = path.resolve(process.cwd(), 'src/lib/decimal.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filePath,
  });
  const mod = { exports: {} as Record<string, unknown> };
  const fn = vm.runInThisContext(`(function(exports, require, module){${output.outputText}\n})`, {
    filename: filePath,
  }) as (e: unknown, r: unknown, m: unknown) => void;
  fn(mod.exports, () => {
    throw new Error('Unexpected require');
  }, mod);
  return mod.exports as typeof import('./decimal');
}

test('sumDecimals adds exact decimal strings without floating-point drift', () => {
  const d = loadDecimalModule();
  assert.equal(d.sumDecimals([]), '0');
  assert.equal(d.sumDecimals(['0.1', '0.2']), '0.3');
  assert.equal(d.sumDecimals(['100.50', '249.50', '50']), '400.00');
  assert.equal(d.sumDecimals(['999999999999.01', '0.02']), '999999999999.03');
  assert.equal(d.sumDecimals(['12.34', 'abc']), null);
});

test('subtractDecimals computes exact remaining balance without floating-point drift', () => {
  const d = loadDecimalModule();
  assert.equal(d.subtractDecimals('1000.00', '350.25'), '649.75');
  assert.equal(d.subtractDecimals('0.3', '0.1'), '0.2');
  assert.equal(d.subtractDecimals('100.00', '100.00'), '0.00');
  assert.equal(d.subtractDecimals('100.00', '125.50'), '-25.50');
  assert.equal(d.subtractDecimals('bad', '10'), null);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadMoney() {
  const filePath = path.resolve(process.cwd(), 'src/lib/money.ts');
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
  return mod.exports as typeof import('./money');
}

test('formatMoney preserves exact decimal strings without floating-point conversion', () => {
  const m = loadMoney();
  assert.equal(m.formatMoney('350', 'INR'), '₹350');
  assert.equal(m.formatMoney('999999999999.95', 'INR'), '₹999999999999.95');
  assert.equal(m.formatMoney('10.2500', 'SYN'), '10.2500 SYN');
  assert.equal(m.formatMoney('45.00', 'USD'), '$45.00');
  assert.equal(m.formatMoney('', 'INR'), '—');
});

test('getInitials generates clean 1-2 character avatar initials', () => {
  const m = loadMoney();
  assert.equal(m.getInitials('Asha Sharma'), 'AS');
  assert.equal(m.getInitials('Anika Rao'), 'AR');
  assert.equal(m.getInitials('Meera'), 'ME');
  assert.equal(m.getInitials(''), '?');
});

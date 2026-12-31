import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadThemeModule() {
  const filePath = path.resolve(process.cwd(), 'src/lib/theme.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: filePath,
  });
  const mod = { exports: {} as Record<string, unknown> };
  const fn = vm.runInThisContext(`(function(exports, require, module){${output.outputText}\n})`, {
    filename: filePath,
  }) as (e: unknown, r: unknown, m: unknown) => void;
  fn(mod.exports, () => {
    throw new Error('Unexpected require inside theme.ts');
  }, mod);
  return mod.exports as typeof import('./theme');
}

test('theme defaults to light and strictly validates stored values', () => {
  const theme = loadThemeModule();
  assert.equal(theme.THEME_STORAGE_KEY, 'labbuddy-theme');
  assert.equal(theme.DEFAULT_THEME_MODE, 'light');
  assert.deepEqual(theme.THEME_MODES, ['light', 'dark', 'system']);

  assert.equal(theme.parseThemeMode('light'), 'light');
  assert.equal(theme.parseThemeMode('dark'), 'dark');
  assert.equal(theme.parseThemeMode('system'), 'system');
  assert.equal(theme.parseThemeMode(null), 'light');
  assert.equal(theme.parseThemeMode(undefined), 'light');
  assert.equal(theme.parseThemeMode('midnight'), 'light');
  assert.equal(theme.parseThemeMode('{"token":"secret"}'), 'light');
});

test('resolveTheme maps light, dark and system modes accurately', () => {
  const theme = loadThemeModule();
  assert.equal(theme.resolveTheme('light', true), 'light');
  assert.equal(theme.resolveTheme('light', false), 'light');
  assert.equal(theme.resolveTheme('dark', false), 'dark');
  assert.equal(theme.resolveTheme('dark', true), 'dark');
  assert.equal(theme.resolveTheme('system', true), 'dark');
  assert.equal(theme.resolveTheme('system', false), 'light');
});

test('THEME_INIT_SCRIPT sets data-theme, dark class and colorScheme before paint', () => {
  const theme = loadThemeModule();

  function runScript(stored: string | null, prefersDark: boolean) {
    const classSet = new Set<string>();
    const el = {
      dataset: {} as Record<string, string>,
      style: { colorScheme: '' },
      classList: {
        toggle(name: string, force?: boolean) {
          if (force) classSet.add(name);
          else classSet.delete(name);
        },
      },
    };
    const sandbox = {
      window: {
        localStorage: { getItem: (k: string) => (k === 'labbuddy-theme' ? stored : null) },
        matchMedia: () => ({ matches: prefersDark }),
      },
      document: { documentElement: el },
    };
    vm.runInNewContext(theme.THEME_INIT_SCRIPT, sandbox);
    return { dataset: el.dataset, colorScheme: el.style.colorScheme, hasDark: classSet.has('dark') };
  }

  assert.deepEqual(runScript(null, true), {
    dataset: { theme: 'light', themeMode: 'light' },
    colorScheme: 'light',
    hasDark: false,
  });
  assert.deepEqual(runScript('dark', false), {
    dataset: { theme: 'dark', themeMode: 'dark' },
    colorScheme: 'dark',
    hasDark: true,
  });
  assert.deepEqual(runScript('system', true), {
    dataset: { theme: 'dark', themeMode: 'system' },
    colorScheme: 'dark',
    hasDark: true,
  });
  assert.deepEqual(runScript('system', false), {
    dataset: { theme: 'light', themeMode: 'system' },
    colorScheme: 'light',
    hasDark: false,
  });
  assert.deepEqual(runScript('corrupt', true), {
    dataset: { theme: 'light', themeMode: 'light' },
    colorScheme: 'light',
    hasDark: false,
  });
});

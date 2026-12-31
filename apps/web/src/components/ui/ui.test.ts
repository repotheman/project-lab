import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type * as ReactType from 'react';
import type * as ReactDomServerType from 'react-dom/server';
import type * as TsType from 'typescript';

const UI_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(UI_DIR, '../..');
const WEB_REQUIRE = createRequire(path.resolve(UI_DIR, '../../../package.json'));
const ts = WEB_REQUIRE('typescript') as typeof TsType;
const React = WEB_REQUIRE('react') as typeof ReactType;
const { renderToStaticMarkup } = WEB_REQUIRE('react-dom/server') as typeof ReactDomServerType;

function resolveModule(specifier: string, fromFile: string): string {
  if (specifier.startsWith('@/')) {
    return resolveCandidate(path.join(SRC_DIR, specifier.slice(2)));
  }
  if (specifier.startsWith('.')) {
    return resolveCandidate(path.resolve(path.dirname(fromFile), specifier));
  }
  return specifier;
}

function resolveCandidate(base: string): string {
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const full = base + ext;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  }
  throw new Error(`Cannot resolve module ${base}`);
}

const cache = new Map<string, { exports: Record<string, unknown> }>();

function loadTsModule(filePath: string): Record<string, unknown> {
  const existing = cache.get(filePath);
  if (existing) return existing.exports;
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const mod: { exports: Record<string, unknown> } = { exports: {} };
  cache.set(filePath, mod);

  const localRequire = (spec: string) => {
    const resolved = resolveModule(spec, filePath);
    if (resolved.startsWith(SRC_DIR)) return loadTsModule(resolved);
    return WEB_REQUIRE(resolved);
  };

  vm.runInThisContext(`(function(exports, require, module, __filename, __dirname){${transpiled}\n})`, {
    filename: filePath,
  })(mod.exports, localRequire, mod, filePath, path.dirname(filePath));

  return mod.exports;
}

const ui = loadTsModule(path.join(UI_DIR, 'index.ts')) as {
  Button: ReactType.ComponentType<Record<string, unknown>>;
  Alert: ReactType.ComponentType<Record<string, unknown>>;
  Badge: ReactType.ComponentType<Record<string, unknown>>;
  DataTable: ReactType.ComponentType<Record<string, unknown>>;
  Tabs: ReactType.ComponentType<Record<string, unknown>>;
  SearchInput: ReactType.ComponentType<Record<string, unknown>>;
  LoadingState: ReactType.ComponentType<Record<string, unknown>>;
  EmptyState: ReactType.ComponentType<Record<string, unknown>>;
  ErrorState: ReactType.ComponentType<Record<string, unknown>>;
  ConfirmDialog: ReactType.ComponentType<Record<string, unknown>>;
};

describe('Shared design system primitives', () => {
  it('renders Button with data-lb-control, variant styling, and loading state', () => {
    const html = renderToStaticMarkup(
      React.createElement(ui.Button, { variant: 'primary', loading: true }, 'Sign in'),
    );
    assert.match(html, /data-lb-control="true"/);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /disabled=""/);
    assert.match(html, /bg-primary/);
    assert.match(html, /text-primary-foreground/);
  });

  it('renders Alert with data-tone attribute so CSS never overrides warning text', () => {
    const warning = renderToStaticMarkup(
      React.createElement(ui.Alert, { tone: 'warning', role: 'alert' }, 'Possible duplicate'),
    );
    assert.match(warning, /data-tone="warning"/);
    assert.match(warning, /role="alert"/);
    assert.match(warning, /text-\[var\(--lb-amber-text\)\]/);
  });

  it('renders Badge tones and semantic DataTable shell', () => {
    const badge = renderToStaticMarkup(React.createElement(ui.Badge, { tone: 'mint' }, 'Active'));
    assert.match(badge, /bg-\[#6bff91\]/);
    assert.match(badge, /text-\[#111111\]/);

    const table = renderToStaticMarkup(
      React.createElement(
        ui.DataTable,
        { ariaLabel: 'Sample queue' },
        React.createElement('thead', null, React.createElement('tr', null, React.createElement('th', { scope: 'col' }, 'Code'))),
      ),
    );
    assert.match(table, /role="region"/);
    assert.match(table, /aria-label="Sample queue"/);
    assert.match(table, /<table/);
    assert.match(table, /scope="col"/);
  });

  it('renders WAI-ARIA Tabs with roving tabindex', () => {
    const html = renderToStaticMarkup(
      React.createElement(ui.Tabs, {
        ariaLabel: 'Section tabs',
        value: 'second',
        onChange: () => {},
        items: [
          { id: 'first', label: 'First' },
          { id: 'second', label: 'Second', badge: 3 },
        ],
      }),
    );
    assert.match(html, /role="tablist"/);
    assert.match(html, /aria-selected="false"/);
    assert.match(html, /aria-selected="true"/);
    assert.match(html, /tabindex="0"/i);
    assert.match(html, /tabindex="-1"/i);
  });

  it('renders SearchInput shortcut hint and clear control', () => {
    const empty = renderToStaticMarkup(React.createElement(ui.SearchInput, { value: '', shortcutHint: '/' }));
    assert.match(empty, /<kbd/);

    const filled = renderToStaticMarkup(
      React.createElement(ui.SearchInput, { value: 'CBC', onChange: () => {}, onClear: () => {} }),
    );
    assert.match(filled, /aria-label="Clear search"/);
  });

  it('renders LoadingState, EmptyState, ErrorState, and closed ConfirmDialog cleanly', () => {
    assert.match(renderToStaticMarkup(React.createElement(ui.LoadingState, { label: 'Loading queue…' })), /role="status"/);
    assert.match(renderToStaticMarkup(React.createElement(ui.EmptyState, { title: 'No records' })), /No records/);
    assert.match(
      renderToStaticMarkup(React.createElement(ui.ErrorState, { message: 'Request failed', onRetry: () => {} })),
      /data-tone="danger"/,
    );
    assert.equal(
      renderToStaticMarkup(
        React.createElement(ui.ConfirmDialog, {
          open: false,
          title: 'Confirm',
          confirmLabel: 'Proceed',
          onConfirm: () => {},
          onCancel: () => {},
        }),
      ),
      '',
    );
  });
});

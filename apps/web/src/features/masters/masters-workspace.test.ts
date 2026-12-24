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
import type * as CatalogModule from './catalog';
import type * as FixturesModule from './synthetic-fixtures';
import type * as PresentationModule from './presentation';
import type { MastersContextSummary, MastersWorkspaceProps } from './types';

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(FEATURE_DIR, '../../../package.json'));

interface WorkspaceExports {
  MastersWorkspace: (props: MastersWorkspaceProps) => ReactType.ReactElement | null;
}

type EffectEntry = { deps: ReadonlyArray<unknown> | undefined; fn: () => void | (() => void); cleanup?: () => void };

function depsEqual(a: ReadonlyArray<unknown> | undefined, b: ReadonlyArray<unknown> | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

function collectNodes(node: unknown, out: Array<ReactType.ReactElement<Record<string, unknown>>> = []): Array<ReactType.ReactElement<Record<string, unknown>>> {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, out);
    return out;
  }
  if (typeof node === 'object' && 'type' in node && 'props' in node) {
    const el = node as ReactType.ReactElement<Record<string, unknown>>;
    out.push(el);
    collectNodes(el.props.children, out);
  }
  return out;
}

function createStatefulHarness(
  baseReact: typeof ReactType,
  compileWorkspace: (mockReact: typeof ReactType) => WorkspaceExports,
) {
  let stateIndex = 0;
  let refIndex = 0;
  let memoIndex = 0;
  let effectIndex = 0;
  let idIndex = 0;

  const states: Array<{ value: unknown }> = [];
  const refs: Array<{ current: unknown }> = [];
  const memos: Array<{ deps: ReadonlyArray<unknown> | undefined; value: unknown }> = [];
  const effects: Array<EffectEntry | undefined> = [];
  const ids: string[] = [];
  let pendingEffects: Array<{ index: number; deps: ReadonlyArray<unknown> | undefined; fn: () => void | (() => void) }> = [];
  let queuedStateUpdate = false;

  const mockReact = {
    ...baseReact,
    useId: () => {
      const i = idIndex++;
      if (ids[i] === undefined) ids[i] = `hid-${i}`;
      return ids[i];
    },
    useState: (initial: unknown) => {
      const i = stateIndex++;
      if (!states[i]) {
        states[i] = { value: typeof initial === 'function' ? (initial as () => unknown)() : initial };
      }
      const setState = (next: unknown) => {
        const resolved = typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[i].value) : next;
        if (!Object.is(states[i].value, resolved)) {
          states[i].value = resolved;
          queuedStateUpdate = true;
        }
      };
      return [states[i].value, setState];
    },
    useRef: (initial: unknown) => {
      const i = refIndex++;
      if (!refs[i]) refs[i] = { current: initial };
      return refs[i];
    },
    useMemo: (factory: () => unknown, deps: ReadonlyArray<unknown> | undefined) => {
      const i = memoIndex++;
      if (!memos[i] || !depsEqual(memos[i].deps, deps)) {
        memos[i] = { deps, value: factory() };
      }
      return memos[i].value;
    },
    useEffect: (fn: () => void | (() => void), deps: ReadonlyArray<unknown> | undefined) => {
      const i = effectIndex++;
      const prev = effects[i];
      if (!prev || !depsEqual(prev.deps, deps)) {
        pendingEffects.push({ index: i, deps, fn });
      }
    },
  } as unknown as typeof ReactType;

  const mod = compileWorkspace(mockReact);

  const renderOnce = (props: MastersWorkspaceProps) => {
    stateIndex = 0;
    refIndex = 0;
    memoIndex = 0;
    effectIndex = 0;
    idIndex = 0;
    pendingEffects = [];
    queuedStateUpdate = false;
    return mod.MastersWorkspace(props);
  };

  const render = (props: MastersWorkspaceProps) => {
    // Capture the very first render output BEFORE effects or follow-up renders run,
    // matching the frame React paints on a prop transition.
    const firstTree = renderOnce(props);
    let lastTree = firstTree;
    let passes = 0;
    while (queuedStateUpdate && passes < 5) {
      passes += 1;
      lastTree = renderOnce(props);
    }
    return {
      firstTree,
      tree: lastTree,
      detailPanelAreaId: (tree = firstTree): string | null => {
        const panel = collectNodes(tree).find(
          el => typeof el.type === 'function' && el.type.name === 'AreaDetailPanel',
        );
        if (!panel) return null;
        const area = panel.props.area as { definition?: { id?: string } } | undefined;
        return area?.definition?.id ?? null;
      },
      hasDetailPanel: (tree = firstTree) =>
        collectNodes(tree).some(
          el => typeof el.type === 'function' && el.type.name === 'AreaDetailPanel',
        ),
      currentNavButton: (tree = firstTree) =>
        collectNodes(tree).find(el => el.type === 'button' && el.props['aria-current'] === 'page') ?? null,
      findAreaButton: (title: string, tree = firstTree) =>
        collectNodes(tree).find(el => {
          if (el.type !== 'button') return false;
          const inner = collectNodes(el.props.children);
          return inner.some(child => child.props.children === title);
        }) ?? null,
      flushEffects: () => {
        const hadWindow = 'window' in globalThis;
        const prevWindow = (globalThis as { window?: unknown }).window;
        if (!hadWindow) {
          (globalThis as { window?: unknown }).window = {
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
          };
        }
        try {
          const queue = pendingEffects;
          pendingEffects = [];
          for (const entry of queue) {
            effects[entry.index]?.cleanup?.();
            const cleanup = entry.fn();
            effects[entry.index] = {
              deps: entry.deps,
              fn: entry.fn,
              cleanup: typeof cleanup === 'function' ? cleanup : undefined,
            };
          }
        } finally {
          if (!hadWindow) {
            delete (globalThis as { window?: unknown }).window;
          } else {
            (globalThis as { window?: unknown }).window = prevWindow;
          }
        }
      },
    };
  };

  return { render };
}

describe('MastersWorkspace isolated synthetic presentation suite', () => {
  let catalog: typeof CatalogModule;
  let presentation: typeof PresentationModule;
  let fixtures: typeof FixturesModule;
  let workspace: WorkspaceExports;
  let React: typeof ReactType;
  let renderToStaticMarkup: (typeof ReactDomServerType)['renderToStaticMarkup'];
  let compileModule: (sourceName: string, localDeps?: Record<string, unknown>) => unknown;

  before(() => {
    const ts = WEB_REQUIRE('typescript') as typeof TsType;
    React = WEB_REQUIRE('react') as typeof ReactType;
    ({ renderToStaticMarkup } = WEB_REQUIRE('react-dom/server') as typeof ReactDomServerType);

    compileModule = (sourceName: string, localDeps: Record<string, unknown> = {}): unknown => {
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

    catalog = compileModule('catalog.ts') as typeof CatalogModule;
    presentation = compileModule('presentation.ts', { './catalog': catalog }) as typeof PresentationModule;
    fixtures = compileModule('synthetic-fixtures.ts') as typeof FixturesModule;
    workspace = compileModule('masters-workspace.tsx', {
      './presentation': presentation,
    }) as WorkspaceExports;
  });

  const renderWorkspace = (props: MastersWorkspaceProps): string =>
    renderToStaticMarkup(React.createElement(workspace.MastersWorkspace, props));

  const newHarness = () =>
    createStatefulHarness(React, mockReact =>
      compileModule('masters-workspace.tsx', {
        react: mockReact,
        './presentation': presentation,
      }) as WorkspaceExports,
    );

  it('defines all eleven ADR-33 Master areas and groups them when explicitly allowlisted', () => {
    assert.equal(catalog.MASTER_AREA_DEFINITIONS.length, 11);
    const ids = catalog.MASTER_AREA_DEFINITIONS.map(def => def.id);
    assert.deepEqual(new Set(ids), new Set(fixtures.ALL_MASTER_AREA_IDS));

    const html = renderWorkspace({
      status: 'ready',
      context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
      allowedAreaIds: fixtures.ALL_MASTER_AREA_IDS,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      showSyntheticNotice: true,
    });

    for (const def of catalog.MASTER_AREA_DEFINITIONS) {
      assert.match(html, new RegExp(def.title), `Missing ADR-33 area: ${def.title}`);
    }
    for (const group of catalog.MASTER_GROUPS) {
      assert.match(html, new RegExp(group.label), `Missing group heading: ${group.label}`);
    }
    assert.match(html, /Synthetic fixture data — non-production preview only/);
    assert.match(html, /Draft — unavailable for operational or clinical use/);
    assert.match(html, /aria-current="page"/);
    assert.match(html, /role="searchbox"/);
    assert.match(html, /aria-keyshortcuts="\/"/);
    // Ensure zero live links, pricing preview embeds, or mutating action buttons exist
    assert.doesNotMatch(html, /<a\s/i);
    assert.doesNotMatch(html, /Synthetic price draft comparison|No winning price/i);
    assert.doesNotMatch(html, /<button[^>]*>(Approve|Publish|Activate|Retire|Submit for review)/i);
  });

  it('discloses zero names, counts, or group headings for omitted, unknown, or unauthorized areas', () => {
    const html = renderWorkspace({
      status: 'ready',
      context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
      allowedAreaIds: ['departments', 'unknown-future-area', 'departments'],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'rates',
    });

    assert.match(html, /Department Master/);
    assert.match(html, /Showing 1 of 1 permitted area\(s\)/);
    assert.doesNotMatch(html, /Rate Master|Billing Settings|Roles and Permissions|Doctor Master|Report Template Master/);
    assert.doesNotMatch(html, /Commercial and billing|Directory and output|Access and governance/);
    assert.doesNotMatch(html, /unknown-future-area/);
    assert.doesNotMatch(html, /Action availability/);
  });

  it('renders allowlisted areas missing summary data as Unavailable (distinct from 0) with no inferred actions', () => {
    const html = renderWorkspace({
      status: 'ready',
      context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
      allowedAreaIds: ['doctors'],
      areas: [],
      selectedAreaId: 'doctors',
    });

    assert.match(html, /Doctor Master/);
    assert.match(html, /Unavailable/);
    assert.match(html, /Metadata summary was not supplied/);
    assert.match(html, /No action availability reported by server/);
    assert.doesNotMatch(html, />0</);
  });

  it('searches strictly within allowlisted areas and never leaks hidden areas', () => {
    const allowed = presentation.resolveAllowedAreas(
      ['departments', 'doctors'],
      fixtures.SYNTHETIC_MASTER_AREAS,
    );
    assert.equal(allowed.length, 2);

    const deptMatches = presentation.searchAllowedAreas(allowed, 'dept');
    assert.deepEqual(
      deptMatches.map(m => m.definition.id),
      ['departments'],
    );
    assert.equal(presentation.searchAllowedAreas(allowed, 'rate').length, 0);
    assert.equal(presentation.searchAllowedAreas(allowed, 'billing').length, 0);
    assert.deepEqual(
      presentation.groupAllowedAreas(allowed).map(g => g.group.id),
      ['clinical', 'operations'],
    );
  });

  it('supports keyboard index navigation across visible allowlisted areas', () => {
    assert.equal(presentation.nextKeyboardIndex(0, 'ArrowDown', 3), 1);
    assert.equal(presentation.nextKeyboardIndex(2, 'ArrowDown', 3), 0);
    assert.equal(presentation.nextKeyboardIndex(0, 'ArrowUp', 3), 2);
    assert.equal(presentation.nextKeyboardIndex(-1, 'ArrowDown', 3), 0);
    assert.equal(presentation.nextKeyboardIndex(-1, 'ArrowUp', 3), 2);
    assert.equal(presentation.nextKeyboardIndex(1, 'Home', 3), 0);
    assert.equal(presentation.nextKeyboardIndex(1, 'End', 3), 2);
    assert.equal(presentation.nextKeyboardIndex(0, 'Enter', 3), null);
    assert.equal(presentation.nextKeyboardIndex(0, 'ArrowDown', 0), null);
  });

  it('distinguishes denied action reasons and locked override explanations safely', () => {
    const html = renderWorkspace({
      status: 'ready',
      context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
      allowedAreaIds: ['tests', 'parameters'],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
    });

    assert.match(html, /Locked — override not permitted/);
    assert.match(html, /Underlying engine semantics require qualified validation before use/);
    assert.match(html, /Disabled by an active Phase 5 release gate/);
    assert.match(html, /Pending independent approval; cannot take effect yet/);

    const paramHtml = renderWorkspace({
      status: 'ready',
      context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
      allowedAreaIds: ['parameters'],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'parameters',
    });
    assert.match(paramHtml, /Authorized laboratory staff have not yet supplied this configuration value/);
    assert.match(paramHtml, />0</);
  });

  it('hides all areas, counts, headers, and details in non-ready and stale states and never leaks error.message', () => {
    const leakedError = 'SQLSTATE 42501 internal policy secret';

    for (const status of ['idle', 'loading', 'denied', 'error', 'stale'] as const) {
      const html = renderWorkspace({
        status,
        context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
        allowedAreaIds: fixtures.ALL_MASTER_AREA_IDS,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'departments',
        error: { status: 403, code: 'ACCESS_DENIED', message: leakedError },
      });

      assert.doesNotMatch(html, /Department Master|Rate Master|Synthetic Diagnostics Laboratory/);
      assert.doesNotMatch(html, /SQLSTATE|internal policy secret/);
      assert.doesNotMatch(html, /Action availability/);
    }

    for (const mismatchProps of [
      { expectedContextRevision: '00000000-0000-4000-8000-000000009999' },
      { expectedAuthorityVersion: 99 },
      { expectedPolicyRevision: 'syn-pol-99' },
    ]) {
      const html = renderWorkspace({
        status: 'ready',
        context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
        allowedAreaIds: fixtures.ALL_MASTER_AREA_IDS,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'departments',
        ...mismatchProps,
      });
      assert.match(html, /Unavailable — context, authority version, or policy revision changed/);
      assert.doesNotMatch(html, /Department Master|Synthetic Diagnostics Laboratory/);
    }

    const missingContextHtml = renderWorkspace({
      status: 'ready',
      context: null,
      allowedAreaIds: ['departments'],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
    });
    assert.match(missingContextHtml, /Unavailable — required Masters context metadata is incomplete/);
    assert.doesNotMatch(missingContextHtml, /Department Master/);
  });

  it('shows empty state without naming omitted areas when allowlist is empty', () => {
    const html = renderWorkspace({
      status: 'ready',
      context: fixtures.SYNTHETIC_MASTERS_CONTEXT,
      allowedAreaIds: [],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
    });
    assert.match(html, /No Master areas are assigned to this context/);
    assert.doesNotMatch(html, /Department Master|Rate Master|Test Master/);
  });

  it('computes collision-free, deduplicated scope keys sensitive to every context dimension', () => {
    const baseCtx = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const baseKey = presentation.computeScopeKey(baseCtx, ['departments', 'tests']);

    // Reordering, duplicates, and unknown IDs represent the same effective allowlist.
    assert.equal(baseKey, presentation.computeScopeKey(baseCtx, ['tests', 'departments', 'departments', 'unknown-id']));

    // Changing any context dimension or effective allowlist changes the key.
    assert.notEqual(baseKey, presentation.computeScopeKey({ ...baseCtx, organizationId: 'org-2' }, ['departments', 'tests']));
    assert.notEqual(baseKey, presentation.computeScopeKey({ ...baseCtx, branchId: 'branch-2' }, ['departments', 'tests']));
    assert.notEqual(baseKey, presentation.computeScopeKey({ ...baseCtx, contextRevision: 'rev-2' }, ['departments', 'tests']));
    assert.notEqual(baseKey, presentation.computeScopeKey({ ...baseCtx, authorityVersion: 15 }, ['departments', 'tests']));
    assert.notEqual(baseKey, presentation.computeScopeKey({ ...baseCtx, policyRevision: 'syn-pol-5' }, ['departments', 'tests']));
    assert.notEqual(baseKey, presentation.computeScopeKey(baseCtx, ['departments']));

    // Colon delimiters inside values cannot collide.
    assert.notEqual(
      presentation.computeScopeKey({ ...baseCtx, authorityVersion: 1, policyRevision: '2:3' }, ['departments']),
      presentation.computeScopeKey({ ...baseCtx, authorityVersion: 12, policyRevision: '3' }, ['departments']),
    );
  });

  it('validates RFC 3339 timestamps strictly and marks malformed values Unavailable', () => {
    assert.equal(presentation.formatMastersTimestamp('2027-01-15T12:30:00Z'), '2027-01-15 12:30:00 UTC');
    assert.equal(presentation.formatMastersTimestamp(null), 'Open-ended');
    assert.equal(presentation.formatMastersTimestamp('2026-02-30T10:00:00Z'), 'Unavailable');
    assert.equal(presentation.formatMastersTimestamp('not-a-date'), 'Unavailable');
    assert.equal(presentation.formatMastersTimestamp('   '), 'Unavailable');
  });

  it('hides controlled selection synchronously on first render when selectedAreaScopeKey mismatches', () => {
    const allowed = ['departments', 'tests'];
    const ctxA = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const ctxB: MastersContextSummary = { ...ctxA, branchId: '00000000-0000-4000-8000-000000009199' };
    const keyA = presentation.computeScopeKey(ctxA, allowed);
    const keyB = presentation.computeScopeKey(ctxB, allowed);

    const mismatchedHtml = renderWorkspace({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      selectedAreaScopeKey: keyA,
    });
    assert.doesNotMatch(mismatchedHtml, /Action availability/);
    assert.doesNotMatch(mismatchedHtml, /aria-current="page"/);

    const nullKeyHtml = renderWorkspace({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      selectedAreaScopeKey: null,
    });
    assert.doesNotMatch(nullKeyHtml, /Action availability/);

    const matchedHtml = renderWorkspace({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      selectedAreaScopeKey: keyB,
    });
    assert.match(matchedHtml, /Action availability/);
    assert.match(matchedHtml, /aria-current="page"/);
  });

  it('hides stale bare controlled selection on first render across all 6 change dimensions even with identical area ID and delayed parent clear', () => {
    const baseCtx = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const baseAllowed = ['departments', 'tests', 'doctors'];
    const transitions: Array<{
      label: string;
      nextContext: MastersContextSummary;
      nextAllowed: string[];
    }> = [
      { label: 'organization', nextContext: { ...baseCtx, organizationId: '00000000-0000-4000-8000-000000009901' }, nextAllowed: baseAllowed },
      { label: 'branch', nextContext: { ...baseCtx, branchId: '00000000-0000-4000-8000-000000009902' }, nextAllowed: baseAllowed },
      { label: 'contextRevision', nextContext: { ...baseCtx, contextRevision: '00000000-0000-4000-8000-000000009903' }, nextAllowed: baseAllowed },
      { label: 'authorityVersion', nextContext: { ...baseCtx, authorityVersion: 15 }, nextAllowed: baseAllowed },
      { label: 'policyRevision', nextContext: { ...baseCtx, policyRevision: 'syn-pol-5' }, nextAllowed: baseAllowed },
      { label: 'allowlist', nextContext: baseCtx, nextAllowed: ['departments', 'tests'] },
    ];

    for (const t of transitions) {
      const calls: Array<{ areaId: string | null; scopeKey: string }> = [];
      const onSelectArea = (areaId: MastersWorkspaceProps['selectedAreaId'], scopeKey: string) => {
        calls.push({ areaId: areaId ?? null, scopeKey });
      };
      const harness = newHarness();

      // Render 1: valid selection in initial context.
      const r1 = harness.render({
        status: 'ready',
        context: baseCtx,
        allowedAreaIds: baseAllowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r1.hasDetailPanel(), true, `${t.label}: expected initial detail panel`);
      assert.ok(r1.currentNavButton(), `${t.label}: expected aria-current on initial render`);
      r1.flushEffects();
      assert.equal(calls.length, 0, `${t.label}: should not clear initial valid selection`);

      // Render 2: context changes while parent delays clearing identical ID ('tests' still allowed!).
      const nextKey = presentation.computeScopeKey(t.nextContext, t.nextAllowed);
      const r2 = harness.render({
        status: 'ready',
        context: t.nextContext,
        allowedAreaIds: t.nextAllowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r2.hasDetailPanel(r2.firstTree), false, `${t.label}: stale panel leaked on first render!`);
      assert.equal(r2.currentNavButton(r2.firstTree), null, `${t.label}: stale aria-current leaked on first render!`);
      r2.flushEffects();
      assert.deepEqual(calls, [{ areaId: null, scopeKey: nextKey }], `${t.label}: expected single clear callback`);

      // Render 3: parent STILL delayed clearing -> stays hidden and does not spam onSelectArea.
      const r3 = harness.render({
        status: 'ready',
        context: t.nextContext,
        allowedAreaIds: t.nextAllowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r3.hasDetailPanel(r3.firstTree), false, `${t.label}: stale panel leaked on repeated delayed render`);
      r3.flushEffects();
      assert.equal(calls.length, 1, `${t.label}: clear callback should not fire repeatedly`);

      // Render 4 & 5: parent clears to null, then selects 'tests' anew under the new scope.
      const r4 = harness.render({
        status: 'ready',
        context: t.nextContext,
        allowedAreaIds: t.nextAllowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: null,
        onSelectArea,
      });
      assert.equal(r4.hasDetailPanel(r4.firstTree), false);
      r4.flushEffects();

      const r5 = harness.render({
        status: 'ready',
        context: t.nextContext,
        allowedAreaIds: t.nextAllowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r5.hasDetailPanel(r5.firstTree), true, `${t.label}: valid new selection after clear must render`);
      assert.ok(r5.currentNavButton(r5.firstTree));
      r5.flushEffects();
      assert.equal(calls.length, 1, `${t.label}: valid new selection must not trigger clear`);
    }
  });

  it('keeps stale selection hidden across denied/stale transitions and recovery, and across round-trip org switch', () => {
    const ctxA = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const ctxB: MastersContextSummary = { ...ctxA, organizationId: '00000000-0000-4000-8000-000000009999' };
    const allowed = ['departments', 'tests'];

    for (const nonReady of ['denied', 'stale', 'error', 'loading', 'idle'] as const) {
      const harness = newHarness();
      const calls: Array<string | null> = [];
      const onSelectArea = (id: MastersWorkspaceProps['selectedAreaId']) => calls.push(id ?? null);

      const r1 = harness.render({
        status: 'ready',
        context: ctxA,
        allowedAreaIds: allowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r1.hasDetailPanel(), true);
      r1.flushEffects();

      const r2 = harness.render({
        status: nonReady,
        context: ctxA,
        allowedAreaIds: allowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r2.hasDetailPanel(r2.firstTree), false, `${nonReady}: must hide on first render`);
      r2.flushEffects();

      // Returning to ready ctxA without clearing stale 'tests' must keep it hidden!
      const r3 = harness.render({
        status: 'ready',
        context: ctxA,
        allowedAreaIds: allowed,
        areas: fixtures.SYNTHETIC_MASTER_AREAS,
        selectedAreaId: 'tests',
        onSelectArea,
      });
      assert.equal(r3.hasDetailPanel(r3.firstTree), false, `${nonReady}: must stay hidden on recovery without clear`);
      r3.flushEffects();
      assert.ok(calls.length >= 1 && calls.every(c => c === null));
    }

    // Round-trip A -> B -> A without parent clearing must stay hidden.
    const rt = newHarness();
    const rA1 = rt.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
    });
    assert.equal(rA1.hasDetailPanel(), true);
    rA1.flushEffects();

    const rB = rt.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
    });
    assert.equal(rB.hasDetailPanel(rB.firstTree), false);
    rB.flushEffects();

    const rA2 = rt.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
    });
    assert.equal(rA2.hasDetailPanel(rA2.firstTree), false);
    rA2.flushEffects();
  });

  it('preserves valid selection on unchanged scope and preserves valid new selections', () => {
    const ctxA = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const allowed = ['departments', 'tests'];
    const calls: Array<{ areaId: string | null; scopeKey: string }> = [];
    const onSelectArea = (areaId: MastersWorkspaceProps['selectedAreaId'], scopeKey: string) => {
      calls.push({ areaId: areaId ?? null, scopeKey });
    };
    const harness = newHarness();

    const r1 = harness.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      onSelectArea,
    });
    assert.equal(r1.hasDetailPanel(), true);
    r1.flushEffects();

    // Unchanged effective scope (new object identity, reordered allowlist with duplicate + unknown).
    const r2 = harness.render({
      status: 'ready',
      context: { ...ctxA },
      allowedAreaIds: ['tests', 'departments', 'tests', 'unknown-x'],
      areas: [...fixtures.SYNTHETIC_MASTER_AREAS],
      selectedAreaId: 'tests',
      onSelectArea,
    });
    assert.equal(r2.hasDetailPanel(r2.firstTree), true);
    r2.flushEffects();
    assert.equal(calls.length, 0);

    // Valid new selection on unchanged scope.
    const r3 = harness.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'departments',
      onSelectArea,
    });
    assert.equal(r3.detailPanelAreaId(r3.firstTree), 'departments');
    r3.flushEffects();
    assert.equal(calls.length, 0);

    // Simultaneous scope change with a NEW bare selection ('tests' !== 'departments') preserves the new selection.
    const ctxB: MastersContextSummary = { ...ctxA, branchId: '00000000-0000-4000-8000-000000009188' };
    const r4 = harness.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      onSelectArea,
    });
    assert.equal(r4.detailPanelAreaId(r4.firstTree), 'tests');
    r4.flushEffects();
    assert.equal(calls.length, 0);

    // Explicit scope-key binding rejects even a DIFFERENT area ID if it still carries ctxA's key.
    const keyA = presentation.computeScopeKey(ctxA, allowed);
    const keyB = presentation.computeScopeKey(ctxB, allowed);
    const r5 = harness.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'departments',
      selectedAreaScopeKey: keyA,
      onSelectArea,
    });
    assert.equal(r5.hasDetailPanel(r5.firstTree), false);
    r5.flushEffects();
    assert.deepEqual(calls, [{ areaId: null, scopeKey: keyB }]);

    // Dropping selectedAreaScopeKey after a mismatch must NOT un-stale the same carried-over ID.
    const r6 = harness.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'departments',
      onSelectArea,
    });
    assert.equal(r6.hasDetailPanel(r6.firstTree), false);
    r6.flushEffects();
  });

  it('keeps unauthorized-at-mount selection hidden when allowlist expands and clears local selection on scope change', () => {
    const ctxA = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const hAuth = newHarness();

    const m1 = hAuth.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: ['departments'],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'rates',
    });
    assert.equal(m1.hasDetailPanel(m1.firstTree), false);
    m1.flushEffects();

    // Expanding allowlist to include 'rates' must NOT revive previously unauthorized bare selection.
    const m2 = hAuth.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: ['departments', 'rates'],
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'rates',
    });
    assert.equal(m2.hasDetailPanel(m2.firstTree), false);
    m2.flushEffects();

    // Uncontrolled local selection clears synchronously when branch changes even if ID stays allowed.
    const hLocal = newHarness();
    const localCalls: Array<{ areaId: string | null; scopeKey: string }> = [];
    const onLocalSelect = (areaId: MastersWorkspaceProps['selectedAreaId'], scopeKey: string) => {
      localCalls.push({ areaId: areaId ?? null, scopeKey });
    };
    const ctxB: MastersContextSummary = { ...ctxA, branchId: '00000000-0000-4000-8000-000000009177' };
    const allowed = ['departments', 'tests'];

    const l1 = hLocal.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      onSelectArea: onLocalSelect,
    });
    const testsBtn = l1.findAreaButton('Test Master');
    assert.ok(testsBtn);
    (testsBtn.props.onClick as () => void)();
    l1.flushEffects();

    const l2 = hLocal.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      onSelectArea: onLocalSelect,
    });
    assert.equal(l2.hasDetailPanel(l2.firstTree), true);
    l2.flushEffects();

    const l3 = hLocal.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      onSelectArea: onLocalSelect,
    });
    assert.equal(l3.hasDetailPanel(l3.firstTree), false);
    l3.flushEffects();
    assert.deepEqual(localCalls, [
      { areaId: 'tests', scopeKey: presentation.computeScopeKey(ctxA, allowed) },
      { areaId: null, scopeKey: presentation.computeScopeKey(ctxB, allowed) },
    ]);
  });

  it('re-allows explicit user click on the same area ID after stale hide in bare mode, while bound mode waits for parent key update', () => {
    const ctxA = fixtures.SYNTHETIC_MASTERS_CONTEXT;
    const ctxB: MastersContextSummary = { ...ctxA, branchId: '00000000-0000-4000-8000-000000009166' };
    const allowed = ['departments', 'tests'];
    const keyA = presentation.computeScopeKey(ctxA, allowed);
    const keyB = presentation.computeScopeKey(ctxB, allowed);

    // Bare mode: explicit user click on 'tests' under ctxB opens 'tests' cleanly.
    const bareCalls: Array<{ areaId: string | null; scopeKey: string }> = [];
    const hBare = newHarness();
    const b1 = hBare.render({
      status: 'ready',
      context: ctxA,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      onSelectArea: (areaId, scopeKey) => bareCalls.push({ areaId, scopeKey }),
    });
    assert.equal(b1.hasDetailPanel(), true);
    b1.flushEffects();

    const b2 = hBare.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      onSelectArea: (areaId, scopeKey) => bareCalls.push({ areaId, scopeKey }),
    });
    assert.equal(b2.hasDetailPanel(b2.firstTree), false);
    b2.flushEffects();

    const btn = b2.findAreaButton('Test Master', b2.tree);
    assert.ok(btn);
    (btn.props.onClick as () => void)();
    const b3 = hBare.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      onSelectArea: (areaId, scopeKey) => bareCalls.push({ areaId, scopeKey }),
    });
    assert.equal(b3.hasDetailPanel(b3.firstTree), true);
    b3.flushEffects();
    assert.deepEqual(bareCalls, [
      { areaId: null, scopeKey: keyB },
      { areaId: 'tests', scopeKey: keyB },
    ]);

    // Bound mode: stays hidden until parent updates selectedAreaScopeKey to keyB.
    const boundCalls: Array<{ areaId: string | null; scopeKey: string }> = [];
    const hBound = newHarness();
    const k1 = hBound.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      selectedAreaScopeKey: keyA,
      onSelectArea: (areaId, scopeKey) => boundCalls.push({ areaId, scopeKey }),
    });
    assert.equal(k1.hasDetailPanel(k1.firstTree), false);
    k1.flushEffects();

    const kBtn = k1.findAreaButton('Test Master', k1.tree);
    assert.ok(kBtn);
    (kBtn.props.onClick as () => void)();
    const k2 = hBound.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      selectedAreaScopeKey: keyA,
      onSelectArea: (areaId, scopeKey) => boundCalls.push({ areaId, scopeKey }),
    });
    assert.equal(k2.hasDetailPanel(k2.firstTree), false);
    k2.flushEffects();

    const k3 = hBound.render({
      status: 'ready',
      context: ctxB,
      allowedAreaIds: allowed,
      areas: fixtures.SYNTHETIC_MASTER_AREAS,
      selectedAreaId: 'tests',
      selectedAreaScopeKey: keyB,
      onSelectArea: (areaId, scopeKey) => boundCalls.push({ areaId, scopeKey }),
    });
    assert.equal(k3.hasDetailPanel(k3.firstTree), true);
    k3.flushEffects();
    assert.deepEqual(boundCalls, [
      { areaId: null, scopeKey: keyB },
      { areaId: 'tests', scopeKey: keyB },
    ]);
  });
});

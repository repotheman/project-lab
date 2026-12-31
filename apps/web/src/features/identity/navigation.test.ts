import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type * as TsType from 'typescript';
import type * as NavModule from './navigation';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_REQUIRE = createRequire(path.resolve(DIR, '../../../package.json'));
const ts = WEB_REQUIRE('typescript') as typeof TsType;

const source = fs.readFileSync(path.join(DIR, 'navigation.ts'), 'utf8');
const transpiled = ts.transpileModule(source, {
  fileName: 'navigation.ts',
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod: { exports: Partial<typeof NavModule> } = { exports: {} };
vm.runInThisContext(`(function(exports, require, module){${transpiled}\n})`, {
  filename: 'navigation.ts',
})(mod.exports, WEB_REQUIRE, mod);

const { buildNavItems, canAccessRoute, resolveWorkspaceRoute, routeToHref } =
  mod.exports as typeof NavModule;

const emptyFlags: NavModule.AccessFlags = {
  branchPermissions: [],
  orgPermissions: [],
  clinicalAvailable: false,
  canReviewClinical: false,
  financeAvailable: false,
  backupRead: false,
};

describe('Workspace navigation and routing', () => {
  it('resolves known workspace slugs and flags unknown routes', () => {
    assert.equal(resolveWorkspaceRoute(undefined), 'home');
    assert.equal(resolveWorkspaceRoute([]), 'home');
    assert.equal(resolveWorkspaceRoute(['reception']), 'reception');
    assert.equal(resolveWorkspaceRoute(['patients']), 'patients');
    assert.equal(resolveWorkspaceRoute(['results']), 'worklist');
    assert.equal(resolveWorkspaceRoute(['worklist']), 'worklist');
    assert.equal(resolveWorkspaceRoute(['employees']), 'administration');
    assert.equal(resolveWorkspaceRoute(['administration']), 'administration');
    assert.equal(resolveWorkspaceRoute(['masters', 'rates']), 'masters-rates');
    assert.equal(resolveWorkspaceRoute(['reports', 'history']), 'report-history');
    assert.equal(resolveWorkspaceRoute(['nonexistent', 'route']), 'not-found');
  });

  it('denies unauthorized modules and shows only permitted sidebar items', () => {
    assert.deepEqual(buildNavItems(emptyFlags), []);
    assert.equal(canAccessRoute('home', emptyFlags), true);
    assert.equal(canAccessRoute('reception', emptyFlags), false);
    assert.equal(canAccessRoute('billing', emptyFlags), false);
    assert.equal(canAccessRoute('administration', emptyFlags), false);

    const receptionOnly: NavModule.AccessFlags = {
      ...emptyFlags,
      branchPermissions: ['patient.read', 'patient.create', 'order.create'],
    };
    const labels = buildNavItems(receptionOnly).map(item => item.label);
    assert.deepEqual(labels, ['Reception', 'Patients']);
    assert.equal(canAccessRoute('billing', receptionOnly), false);
    assert.equal(canAccessRoute('worklist', receptionOnly), false);
  });

  it('maps every nav item href cleanly back to its route', () => {
    const fullFlags: NavModule.AccessFlags = {
      branchPermissions: [
        'dashboard.read',
        'audit.read',
        'jobs.read',
        'estimate.create',
        'patient.read',
        'order.read',
        'invoice.read',
        'sample.read',
        'worklist.read',
        'result.read',
        'report.read',
        'catalog.read',
        'organization.read',
        'employee.manage',
      ],
      orgPermissions: ['catalog.read', 'catalog.manage', 'backup.read'],
      clinicalAvailable: true,
      canReviewClinical: true,
      financeAvailable: true,
      backupRead: true,
    };
    const items = buildNavItems(fullFlags);
    assert.ok(items.length >= 12);
    for (const item of items) {
      assert.equal(routeToHref(item.id), item.href);
      const slug = item.href.replace(/^\/workspace\/?/, '').split('/').filter(Boolean);
      assert.equal(resolveWorkspaceRoute(slug), item.id);
    }
  });
});

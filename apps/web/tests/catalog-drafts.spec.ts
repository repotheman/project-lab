import { expect, test, type Page, type Route } from '@playwright/test';

const ORG_ID = '00000000-0000-4000-8000-000000001001';
const MEMBERSHIP_ID = '00000000-0000-4000-8000-000000002001';
const BRANCH_1 = '00000000-0000-4000-8000-000000003001';
const BRANCH_2 = '00000000-0000-4000-8000-000000003002';
const REV_1 = '00000000-0000-4000-8000-000000004001';
const REV_2 = '00000000-0000-4000-8000-000000004002';
const DEPT_ID = '00000000-0000-4000-8000-000000005001';
const INACTIVE_TEST_ID = '00000000-0000-4000-8000-000000006001';
const ACTIVE_TEST_ID = '00000000-0000-4000-8000-000000006002';
const USER_ID = '00000000-0000-4000-8000-000000007001';

type MockDraftRecord = {
  id: string;
  testId: string;
  revision: number;
  reason: string;
  definition: Record<string, unknown>;
  createdAt: string;
};

type MockScenario = {
  permissions: string[];
  organizationPermissions: string[];
  secondBranchPermissions?: string[];
  secondBranchOrgPermissions?: string[];
  includeActiveTest?: boolean;
  initialDraftCount?: number;
  onDraftPost?: (
    route: Route,
    body: Record<string, unknown>,
    idempotencyKey: string | undefined,
  ) => Promise<void>;
  onDraftGet?: (route: Route, pageParam: number, sizeParam: number) => Promise<void>;
};

function buildMockDraft(revision: number, reason?: string): MockDraftRecord {
  const revHex = revision.toString(16).padStart(4, '0');
  return {
    id: `00000000-0000-4000-8000-00000000${revHex}`,
    testId: INACTIVE_TEST_ID,
    revision,
    reason: reason ?? (revision === 1 ? 'Initial synthetic draft snapshot' : `Synthetic draft revision ${revision}`),
    definition: {
      name: 'Synthetic Inactive Panel',
      department: DEPT_ID,
      parameters: [
        {
          code: 'BASE_NUM',
          label: 'Baseline numeric parameter',
          kind: 'NUMERIC',
          unit: { code: 'syn', label: 'Synthetic unit' },
          options: [],
          ranges: [
            {
              criteria: 'Synthetic group',
              display: 'Draft range',
              lower: '1.250000',
              includeLower: true,
              upper: '9.500000',
              includeUpper: false,
              criticalReviewNote: null,
            },
          ],
        },
      ],
      specimens: [{ material: 'Synthetic matrix', instructions: 'Draft handling only' }],
      turnaroundReviewNote: 'Unreviewed note',
    },
    createdAt: `2026-12-20T09:${String(revision % 60).padStart(2, '0')}:00Z`,
  };
}

async function installMockApi(page: Page, scenario: MockScenario) {
  let currentBranch = BRANCH_1;
  let currentRevision = REV_1;
  const count = scenario.initialDraftCount ?? 1;
  const draftRecords: MockDraftRecord[] = Array.from({ length: count }, (_, idx) => buildMockDraft(idx + 1));

  const makeSession = () => ({
    userId: USER_ID,
    contextRevision: currentRevision,
    membershipId: MEMBERSHIP_ID,
    branchId: currentBranch,
    lockSeconds: 3600,
    idleSeconds: 3600,
    scopes: [
      {
        organizationId: ORG_ID,
        organizationName: 'Synthetic Lab Org',
        membershipId: MEMBERSHIP_ID,
        branchId: BRANCH_1,
        branchName: 'Synthetic Branch 1',
        displayName: 'Synthetic Editor',
        permissions: scenario.permissions,
        organizationPermissions: scenario.organizationPermissions,
        authorizationVersion: 1,
      },
      {
        organizationId: ORG_ID,
        organizationName: 'Synthetic Lab Org',
        membershipId: MEMBERSHIP_ID,
        branchId: BRANCH_2,
        branchName: 'Synthetic Branch 2',
        displayName: 'Synthetic Editor',
        permissions: scenario.secondBranchPermissions ?? scenario.permissions,
        organizationPermissions: scenario.secondBranchOrgPermissions ?? scenario.organizationPermissions,
        authorizationVersion: 1,
      },
    ],
  });

  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    if (pathname === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { token: 'synthetic-csrf-token' } });
    }
    if (pathname === '/api/v1/me') {
      return route.fulfill({ json: makeSession() });
    }
    if (pathname === '/api/v1/workspace') {
      return route.fulfill({
        json: {
          branchId: currentBranch,
          branchName: currentBranch === BRANCH_1 ? 'Synthetic Branch 1' : 'Synthetic Branch 2',
        },
      });
    }
    if (pathname === '/api/v1/context' && method === 'POST') {
      const input = req.postDataJSON() as { branchId: string };
      currentBranch = input.branchId;
      currentRevision = input.branchId === BRANCH_1 ? REV_1 : REV_2;
      return route.fulfill({ json: makeSession() });
    }
    if (pathname === '/api/v1/catalog/departments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: DEPT_ID,
              code: 'SYN_DEPT',
              name: 'Synthetic Department',
              active: true,
              version: 1,
              createdAt: '2026-12-20T08:00:00Z',
            },
          ],
          page: 0,
          size: 25,
          total: 1,
        },
      });
    }
    if (pathname === '/api/v1/catalog/tests') {
      const items = [
        {
          id: INACTIVE_TEST_ID,
          code: 'SYN_INACT',
          name: 'Synthetic Inactive Panel',
          departmentId: DEPT_ID,
          active: false,
          version: 1,
          createdAt: '2026-12-20T08:30:00Z',
        },
      ];
      if (scenario.includeActiveTest) {
        items.push({
          id: ACTIVE_TEST_ID,
          code: 'SYN_ACT',
          name: 'Synthetic Active Test',
          departmentId: DEPT_ID,
          active: true,
          version: 2,
          createdAt: '2026-12-20T08:45:00Z',
        });
      }
      return route.fulfill({ json: { items, page: 0, size: 25, total: items.length } });
    }
    if (pathname === `/api/v1/catalog/tests/${INACTIVE_TEST_ID}/drafts` && method === 'GET') {
      const pageParam = Number(url.searchParams.get('page') ?? '0');
      const sizeParam = Number(url.searchParams.get('size') ?? '10');
      if (scenario.onDraftGet) {
        await scenario.onDraftGet(route, pageParam, sizeParam);
        return;
      }
      const sorted = [...draftRecords].sort((a, b) => b.revision - a.revision);
      const offset = pageParam * sizeParam;
      return route.fulfill({
        json: {
          items: sorted.slice(offset, offset + sizeParam),
          page: pageParam,
          size: sizeParam,
          total: sorted.length,
        },
      });
    }
    if (pathname === `/api/v1/catalog/tests/${INACTIVE_TEST_ID}/drafts` && method === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      const idempotencyKey = req.headers()['idempotency-key'];
      if (scenario.onDraftPost) {
        await scenario.onDraftPost(route, body, idempotencyKey);
        return;
      }
      const nextRev = draftRecords.length + 1;
      const created = buildMockDraft(nextRev, String(body.reason ?? ''));
      created.definition = body.definition as Record<string, unknown>;
      draftRecords.push(created);
      return route.fulfill({ status: 201, json: created });
    }

    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  return { draftRecords };
}

test('dual org grant opens clinical drafts for inactive tests only, views immutable history, and omits forbidden controls', async ({
  page,
}) => {
  await installMockApi(page, {
    permissions: ['workspace.read'],
    organizationPermissions: ['catalog.read', 'catalog.manage'],
    includeActiveTest: true,
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();

  const inactiveRow = page.getByRole('row').filter({ hasText: 'SYN_INACT' });
  const activeRow = page.getByRole('row').filter({ hasText: 'SYN_ACT' });
  await expect(inactiveRow.getByRole('button', { name: 'Drafts' })).toBeVisible();
  await expect(activeRow.getByRole('button', { name: 'Drafts' })).toHaveCount(0);

  await inactiveRow.getByRole('button', { name: 'Drafts' }).click();
  await expect(page.getByText('Draft — unavailable for clinical use')).toBeVisible();
  await expect(page.getByText('Initial synthetic draft snapshot')).toBeVisible();

  await page.getByRole('button', { name: 'View snapshot' }).click();
  await expect(page.getByText('Revision #1 (immutable snapshot)')).toBeVisible();
  await expect(page.getByText('1.250000 (inclusive)')).toBeVisible();
  await expect(page.getByText('9.500000 (exclusive)')).toBeVisible();

  await expect(
    page.getByRole('button', { name: /approve|publish|activate|submit for review|return|withdraw|price/i }),
  ).toHaveCount(0);

  const storageCounts = await page.evaluate(() => ({
    local: localStorage.length,
    session: sessionStorage.length,
  }));
  expect(storageCounts).toEqual({ local: 0, session: 0 });
});

test('branch-only catalog grants and single org catalog.manage cannot open clinical drafts', async ({ page }) => {
  await installMockApi(page, {
    permissions: ['workspace.read', 'catalog.read', 'catalog.manage'],
    organizationPermissions: [],
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'SYN_INACT', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drafts' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add inactive test' })).toHaveCount(0);
});

test('employee inspection separates current sources from branch role changes and hides stale data', async ({page})=>{
  await installMockApi(page,{permissions:['workspace.read','employee.manage','role.manage'],organizationPermissions:[]});
  const employee='00000000-0000-4000-8000-000000009001';
  const role={id:'00000000-0000-4000-8000-000000009002',version:1,name:'Front desk',permissionCodes:['patient.read']};
  let wrongBranch=false;
  await page.route('**/api/v1/employees?*',route=>route.fulfill({json:{total:1,items:[
    {id:employee,version:1,displayName:'Demo staff',active:true,roleIds:[role.id]},
  ]}}));
  await page.route('**/api/v1/roles?*',route=>route.fulfill({json:{total:1,items:[role]}}));
  await page.route('**/api/v1/permissions?*',route=>route.fulfill({json:{total:1,items:[{code:'patient.read'}]}}));
  await page.route('**/api/v1/employees/*/access',route=>route.fulfill({json:{
    membershipId:employee,branchId:wrongBranch?BRANCH_2:BRANCH_1,membershipActive:true,
    organizationGrants:['catalog.read'],branchRoles:[role],
  }}));
  await page.goto('/login');
  await page.getByRole('button',{name:'Administration'}).click();
  await page.getByText('View grants').click();
  await expect(page.getByText('Organization grants · catalog.read')).toBeVisible();
  await expect(page.getByRole('cell',{name:'Front desk'})).toBeVisible();
  wrongBranch=true;
  await page.getByText('Refresh grants').click();
  await expect(page.getByRole('alert').filter({hasText:'Employee or branch changed'})).toBeVisible();
  await expect(page.getByText('patient.read')).toHaveCount(0);
  await page.getByRole('button',{name:'Cancel'}).click();
  await page.getByText('Assign roles').click();
  await page.getByLabel('Front desk').uncheck();
  await expect(page.getByText('Removed · patient.read')).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Roles',exact:true}).click();
  await page.getByText('Copy role').click();
  await expect(page.getByLabel('Role name')).toHaveValue('');
  await expect(page.getByLabel('patient.read')).toBeChecked();
  await expect(page.getByText('Added · patient.read')).toBeVisible();
});

test('Test Master offers departments beyond the first hundred and requests the chosen sort', async ({page})=>{
  await installMockApi(page,{permissions:['workspace.read'],organizationPermissions:['catalog.manage','catalog.read']});
  await page.route('**/api/v1/catalog/departments?*',async route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.get('size')!=='100') return route.fallback();
    const index=Number(params.get('page')??0);
    const items=Array.from({length:index===0?100:1},(_,i)=>{
      const code=String(index*100+i+1);
      return {id:'00000000-0000-4000-8000-'+code.padStart(12,'0'),name:'Fixture '+code,code,active:true,version:0};
    });
    await route.fulfill({json:{page:index,size:100,total:101,items}});
  });
  await page.goto('/login');
  await page.getByRole('button',{name:'Masters',exact:true}).click();
  await page.getByRole('navigation',{name:'Masters areas'}).getByRole('button',{name:/Test Master/}).click();
  const picker=page.getByRole('combobox',{name:'Department',exact:true}).nth(1);
  await picker.selectOption({label:'Fixture 101 (101)'});
  await expect(picker).toHaveValue('00000000-0000-4000-8000-000000000101');
  const sorted=page.waitForRequest(req=>req.url().includes('/catalog/tests?') && new URL(req.url()).searchParams.get('sort')==='name');
  await page.getByLabel('Sort tests').selectOption('name');
  await sorted;
});

test('Masters allowlist opens the scoped catalog without pricing or private draft escalation', async ({ page }) => {
  await installMockApi(page, { permissions: ['workspace.read', 'catalog.read'], organizationPermissions: [] });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Masters', exact: true }).click();
  const areas=page.getByRole('navigation', { name: 'Masters areas' });
  await expect(areas.getByRole('button')).toHaveCount(2);
  await expect(areas.getByText(/Rate Master|Package Master/)).toHaveCount(0);
  await areas.getByRole('button', { name: /Test Master/ }).click();
  await expect(page.getByRole('cell', { name: 'SYN_INACT', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drafts' })).toHaveCount(0);
});

test('missing org catalog.read denies clinical draft entry even when branch catalog.read exists', async ({ page }) => {
  await installMockApi(page, {
    permissions: ['workspace.read', 'catalog.read'],
    organizationPermissions: ['catalog.manage'],
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'SYN_INACT', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drafts' })).toHaveCount(0);
});

test('conflict on older history page requires successful page-zero reload, blocks bypasses, preserves edits on failed reload, and sends fresh key after rebase', async ({
  page,
}) => {
  const seenPosts: Array<{ key: string | undefined; expectedRevision: unknown; reason: unknown }> = [];
  const seenGets: Array<{ page: number; size: number }> = [];
  let postAttempt = 0;
  let reloadShouldFail = true;

  const { draftRecords } = await installMockApi(page, {
    permissions: ['workspace.read'],
    organizationPermissions: ['catalog.read', 'catalog.manage'],
    initialDraftCount: 11,
    onDraftGet: async (route, pageParam, sizeParam) => {
      seenGets.push({ page: pageParam, size: sizeParam });
      if (postAttempt >= 2 && reloadShouldFail) {
        reloadShouldFail = false;
        await route.fulfill({ status: 500, json: { code: 'INTERNAL_SERVER_ERROR' } });
        return;
      }
      const sorted = [...draftRecords].sort((a, b) => b.revision - a.revision);
      const offset = pageParam * sizeParam;
      await route.fulfill({
        json: {
          items: sorted.slice(offset, offset + sizeParam),
          page: pageParam,
          size: sizeParam,
          total: sorted.length,
        },
      });
    },
    onDraftPost: async (route, body, idempotencyKey) => {
      postAttempt += 1;
      seenPosts.push({ key: idempotencyKey, expectedRevision: body.expectedRevision, reason: body.reason });
      if (postAttempt === 1) {
        await route.abort('failed');
        return;
      }
      if (postAttempt === 2) {
        const concurrent = buildMockDraft(12, 'Concurrent revision from another editor');
        draftRecords.push(concurrent);
        await route.fulfill({ status: 409, json: { code: 'STALE_REVISION' } });
        return;
      }
      const created = buildMockDraft(13, String(body.reason ?? ''));
      created.definition = body.definition as Record<string, unknown>;
      draftRecords.push(created);
      await route.fulfill({ status: 201, json: created });
    },
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await page.getByRole('button', { name: 'Drafts' }).click();

  // Navigate to older history page (page index 1 -> displays "Page 2 of 2") and open snapshot viewer.
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await expect(page.getByText('Initial synthetic draft snapshot')).toBeVisible();
  await page.getByRole('button', { name: 'View snapshot' }).click();
  await expect(page.getByText('Revision #1 (immutable snapshot)')).toBeVisible();

  await page.getByLabel('Revision reason (required, max 500 characters)').fill('My preserved unsaved edit');
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByLabel('Parameter code').fill('hgb_syn');
  await page.getByLabel('Parameter label').fill('Synthetic param');

  // Attempt 1 aborts -> retry unchanged must reuse exact Idempotency-Key
  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Connection interrupted\. Retry unchanged/i)).toBeVisible();

  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Reload required before submitting — unsaved edits are preserved/i)).toBeVisible();
  expect(seenPosts[0].key).toBeTruthy();
  expect(seenPosts[1].key).toBe(seenPosts[0].key);

  // Immediately after 409 (before reload): rebase, save, reset, snapshot copy, list copy, and pagination are ALL blocked.
  await expect(page.getByRole('button', { name: 'Rebase unavailable until reloaded' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save new draft revision' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reset blank form' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  for (const copyBtn of await page.getByRole('button', { name: 'Copy into new draft' }).all()) {
    await expect(copyBtn).toBeDisabled();
  }

  // First reload attempt fails (500) on page 0 -> edits remain preserved and all gates stay locked.
  const getsBeforeFailedReload = seenGets.length;
  await page.getByRole('button', { name: 'Reload latest revisions' }).click();
  await expect(page.getByText(/Failed to reload page 0 latest revisions/i)).toBeVisible();
  expect(seenGets.slice(getsBeforeFailedReload)).toEqual([{ page: 0, size: 10 }]);
  await expect(page.getByLabel('Revision reason (required, max 500 characters)')).toHaveValue(
    'My preserved unsaved edit',
  );
  await expect(page.getByRole('button', { name: 'Rebase unavailable until reloaded' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save new draft revision' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reset blank form' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled();

  // Second reload succeeds on page 0 -> displays revision #12 and enables explicit rebase (Save still disabled until rebase).
  const getsBeforeOkReload = seenGets.length;
  await page.getByRole('button', { name: 'Reload latest revisions' }).click();
  await expect(page.getByText('Concurrent revision from another editor')).toBeVisible();
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  expect(seenGets.slice(getsBeforeOkReload)).toEqual([{ page: 0, size: 10 }]);
  await expect(page.getByRole('button', { name: 'Save new draft revision' })).toBeDisabled();

  await page.getByRole('button', { name: 'Rebase draft onto revision #12' }).click();
  await expect(page.getByRole('button', { name: 'Save new draft revision' })).toBeEnabled();
  await expect(page.getByLabel('Revision reason (required, max 500 characters)')).toHaveValue(
    'My preserved unsaved edit',
  );

  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Saved immutable draft revision #13/i)).toBeVisible();
  expect(seenPosts[2].expectedRevision).toBe(12);
  expect(seenPosts[2].key).not.toBe(seenPosts[0].key);
});

test('delayed double submission sends exactly one POST request', async ({ page }) => {
  let postCount = 0;

  await installMockApi(page, {
    permissions: ['workspace.read'],
    organizationPermissions: ['catalog.read', 'catalog.manage'],
    onDraftPost: async (route, body) => {
      postCount += 1;
      await page.waitForTimeout(500);
      expect(body.definition).toMatchObject({ timing: { startEvent: 'Fixture A', endEvent: 'Fixture B', minutes: '12' } });
      const created = buildMockDraft(2, String(body.reason ?? ''));
      created.definition = body.definition as Record<string, unknown>;
      await route.fulfill({ status: 201, json: created });
    },
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await page.getByRole('button', { name: 'Drafts' }).click();

  await page.getByLabel('Revision reason (required, max 500 characters)').fill('Double-submit guard check');
  await page.getByLabel('Proposed turnaround start event').fill('Fixture A');
  await page.getByLabel('Proposed end event').fill('Fixture B');
  await page.getByLabel('Target minutes').fill('12');
  await page.getByRole('button', { name: 'Save new draft revision' }).click();

  // Attempt second submit synchronously while first POST is delayed in-flight.
  await expect(page.getByRole('button', { name: 'Saving draft revision…' })).toBeDisabled();
  await page.locator('form').evaluate(formEl => {
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

  await expect(page.getByText(/Saved immutable draft revision #2/i)).toBeVisible();
  expect(postCount).toBe(1);
});

test('structured draft proposals retain age, purpose, arithmetic and container without activating', async ({ page }) => {
  let sent: unknown;
  await installMockApi(page, {
    permissions: ['workspace.read'],
    organizationPermissions: ['catalog.read', 'catalog.manage'],
    onDraftPost: async (route, body) => {
      sent = body.definition;
      await route.fulfill({ status: 201, json: { ...buildMockDraft(2, 'Synthetic'), definition: sent } });
    },
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await page.getByRole('button', { name: 'Drafts' }).click();
  await page.getByLabel('Revision reason (required, max 500 characters)').fill('Synthetic');
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByLabel('Parameter code').fill('DEMO');
  await page.getByLabel('Parameter label').fill('Synthetic');
  await page.getByLabel('Include optional unit').check();
  await page.getByLabel('Unit code').fill('1');
  await page.getByLabel('Unit label').fill('Synthetic');
  await page.getByLabel('Draft formula').fill('2 + 3');
  await page.getByRole('button', { name: 'Add range' }).click();
  await page.getByLabel('Proposed criteria').fill('Synthetic');
  await page.getByLabel('Display text').fill('Fixture');
  await page.getByLabel('Range purpose').selectOption('REFERENCE');
  await page.getByLabel('Sex criterion').fill('Fixture');
  await page.getByLabel('Minimum age').fill('0');
  await page.getByLabel('Age unit').selectOption('DAYS');
  await page.getByRole('button', { name: 'Add specimen' }).click();
  await page.getByLabel('Material').fill('Fixture');
  await page.getByLabel('Container (optional)').fill('Synthetic');
  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Saved immutable draft revision #2/i)).toBeVisible();
  expect(sent).toMatchObject({
    parameters: [{ formula: '2 + 3', ranges: [{ purpose: 'REFERENCE',
      applicability: { sex: 'Fixture', minAge: '0', ageUnit: 'DAYS', maxAge: null } }] }],
    specimens: [{ container: 'Synthetic' }],
  });
  expect(sent).not.toHaveProperty('active');
});

test('access loss during post-conflict reload clears conflict and draft content', async ({ page }) => {
  let postSeen = false;

  await installMockApi(page, {
    permissions: ['workspace.read'],
    organizationPermissions: ['catalog.read', 'catalog.manage'],
    onDraftGet: async (route, pageParam, sizeParam) => {
      if (postSeen) {
        await route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } });
        return;
      }
      await route.fulfill({
        json: {
          items: [buildMockDraft(1)],
          page: pageParam,
          size: sizeParam,
          total: 1,
        },
      });
    },
    onDraftPost: async route => {
      postSeen = true;
      await route.fulfill({ status: 409, json: { code: 'STALE_REVISION' } });
    },
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await page.getByRole('button', { name: 'Drafts' }).click();

  await page.getByLabel('Revision reason (required, max 500 characters)').fill('Will lose access');
  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Reload required before submitting/i)).toBeVisible();

  await page.getByRole('button', { name: 'Reload latest revisions' }).click();
  await expect(page.getByText('Draft session or access unavailable')).toBeVisible();
  await expect(page.getByText('Initial synthetic draft snapshot')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save new draft revision' })).toHaveCount(0);
  await expect(page.getByText(/Reload required before submitting/i)).toHaveCount(0);
});

test('changing branch context clears draft view and prevents stale draft carryover', async ({ page }) => {
  await installMockApi(page, {
    permissions: ['workspace.read'],
    organizationPermissions: ['catalog.read', 'catalog.manage'],
    secondBranchOrgPermissions: [],
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  await page.getByRole('button', { name: 'Drafts' }).click();
  await expect(page.getByText('Initial synthetic draft snapshot')).toBeVisible();

  await page.getByRole('button', { name: 'Back to test definitions' }).click();
  await page.getByRole('button', { name: 'Back to workspace' }).click();
  await page.getByRole('button', { name: 'Change location' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Synthetic Branch 2' });
  await page.getByText('Open workspace').click();

  await expect(page.getByRole('button', { name: 'Catalog', exact: true })).toHaveCount(0);
  await expect(page.getByText('Initial synthetic draft snapshot')).toHaveCount(0);
});

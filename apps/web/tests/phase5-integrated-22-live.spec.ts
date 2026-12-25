import { createHash, createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ timeout: 180_000 });
test.use({ actionTimeout: 15_000 });

function totp(password: string, suffix: string, stepOffset = 0): string {
  const secret = createHash('sha256').update(password + suffix).digest();
  const counter = BigInt(Math.floor(Date.now() / 1000 / 30) + stepOffset);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(counter);
  const hmac = createHmac('sha1', secret).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(bin % 1_000_000).padStart(6, '0');
}

async function signIn(page: Page, baseUrl: string, username: string, password: string, branchLabel: string, totpSuffix?: string, selectBranch = true) {
  await page.goto(baseUrl + '/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  if (totpSuffix) {
    await page.getByLabel('Authenticator code').fill(totp(password, totpSuffix));
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (selectBranch) {
    await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: branchLabel });
    await page.getByText('Open workspace').click();
  }
  await expect(page.getByRole('heading', { name: branchLabel })).toBeVisible();
}

async function openMaster(page: Page, areaPattern: RegExp) {
  const backBtn = page.getByRole('button', { name: '← Masters' });
  const backMasters = page.getByRole('button', { name: 'Back to Masters' });
  const backWs = page.getByRole('button', { name: 'Back to workspace' });
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.click();
  } else if (await backMasters.isVisible().catch(() => false)) {
    await backMasters.click();
  } else if (await backWs.isVisible().catch(() => false)) {
    await backWs.click();
    await page.getByRole('button', { name: 'Masters', exact: true }).click();
  } else {
    const mastersBtn = page.getByRole('button', { name: 'Masters', exact: true });
    if (await mastersBtn.isVisible().catch(() => false)) await mastersBtn.click();
  }
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: areaPattern }).click();
}

test('integrated 22-step Phase 5 workflow and scenarios A-E on one synthetic organization', async ({ browser, baseURL }) => {
  const password = process.env.LAB_TEST_PASSWORD;
  if (!password || !baseURL) throw new Error('Seed the isolated Phase 5 integrated stack');
  const orgBUrl = baseURL.replace('127.0.0.1', 'localhost');
  const s = Date.now().toString().slice(-6);
  const deptCode = 'DP' + s;
  const deptName = 'Integrated Dept ' + s;
  const refCode = 'RF' + s;
  const param1Code = 'PA' + s;
  const param2Code = 'PB' + s;
  const cntCode = 'CT' + s;
  const specCode = 'SP' + s;
  const test1Code = 'TS1' + s;
  const test2Code = 'TS2' + s;
  const profileCode = 'PF' + s;
  const pkgCode = 'PK' + s;
  const rateCatCode = 'RC' + s;
  const orgRateCode = 'OR' + s;
  const brRateCode = 'BR' + s;
  const discCode = 'DC' + s;

  // =========================================================================
  // Steps 1-20 & Scenarios A + B: One coherent record graph via p5-master
  // =========================================================================
  const masterCtx = await browser.newContext({ baseURL });
  const page = await masterCtx.newPage();
  try {
    // Step 1: Sign in
    await signIn(page, baseURL, 'p5-master', password, 'Integrated Branch A1', ':p5master');

    // Verify p5-master does NOT see Settings (Turnaround/Billing Settings require Decisions A/B perms)
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);

    // Step 2: Create department
    await openMaster(page, /Department Master/);
    await page.getByLabel('Department code').fill(deptCode);
    await page.getByLabel('Department name').fill(deptName);
    await page.getByRole('button', { name: 'Add department' }).click();
    await expect(page.getByText(`Department ${deptCode} created.`)).toBeVisible();

    // Steps 6a: Create both inactive tests now while in Catalog so they are ready for clinical drafts
    await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
    for (const [tCode, tName] of [
      [test1Code, 'Synthetic Single ' + s],
      [test2Code, 'Synthetic Multi ' + s],
    ]) {
      await page.getByLabel('Test code').fill(tCode);
      await page.getByLabel('Test name').fill(tName);
      await page.getByLabel('Department').nth(1).selectOption({ label: `${deptName} (${deptCode})` });
      await page.getByRole('button', { name: 'Add inactive test' }).click();
      await expect(page.getByText(`Test ${tCode} created as inactive draft.`)).toBeVisible();
    }

    // Step 5 / Scenario A: Create standalone reusable Reference Range draft #1
    await openMaster(page, /Parameter Master/);
    await page.getByRole('button', { name: 'Reference Ranges', exact: true }).click();
    await page.getByRole('button', { name: 'New reference configuration' }).click();
    await page.getByLabel('Reference code').fill(refCode);
    await page.getByLabel('Name', { exact: true }).fill('Synthetic Ref ' + s);
    await page.getByLabel('Unit code').fill('unit');
    await page.getByLabel('Unit label').fill('Synthetic unit');
    await page.getByLabel('Criteria label').fill('Synthetic adult band');
    await page.getByLabel('Display text').fill('10.0 to 20.0 unit');
    await page.getByLabel('Lower bound', { exact: true }).fill('10.0');
    await page.getByLabel('Lower boundary').selectOption('true');
    await page.getByLabel('Upper bound', { exact: true }).fill('20.0');
    await page.getByLabel('Upper boundary').selectOption('true');
    await page.getByLabel('Revision reason').fill('Initial synthetic reference v1');
    await page.getByRole('button', { name: 'Save reference draft' }).click();
    await expect(page.getByText(`Saved reference configuration ${refCode} revision #1.`)).toBeVisible();

    // Steps 3-4: Create multiple reusable parameters (PA pinning REF #1, PB descriptive)
    await page.getByRole('button', { name: 'Parameters', exact: true }).click();
    await page.getByRole('button', { name: 'New parameter' }).click();
    await page.getByLabel('Parameter code').fill(param1Code);
    await page.getByLabel('Parameter label').fill('Synthetic Numeric ' + s);
    const refSelect = page.getByLabel(/Reusable Reference Range/);
    const refOptVal = await refSelect.locator('option', { hasText: refCode }).getAttribute('value');
    if (!refOptVal) throw new Error('Reference option missing');
    await refSelect.selectOption(refOptVal);
    await page.getByLabel('Revision reason').fill('Pin reference v1');
    await page.getByRole('button', { name: 'Save parameter draft' }).click();
    await expect(page.getByText(`Saved ${param1Code} revision #1.`)).toBeVisible();

    await page.getByRole('button', { name: 'New parameter' }).click();
    await page.getByLabel('Parameter code').fill(param2Code);
    await page.getByLabel('Parameter label').fill('Synthetic Text ' + s);
    await page.getByLabel('Result kind').selectOption('DESCRIPTIVE');
    await page.getByLabel('Revision reason').fill('Reusable descriptive parameter');
    await page.getByRole('button', { name: 'Save parameter draft' }).click();
    await expect(page.getByText(`Saved ${param2Code} revision #1.`)).toBeVisible();

    // Step 10 / Scenario B: Create standalone Container #1 and Specimen #1 pinning Container #1
    await openMaster(page, /Specimen Master/);
    await page.getByRole('button', { name: 'Containers', exact: true }).click();
    await page.getByRole('button', { name: 'New container' }).click();
    await page.getByLabel('Container code').fill(cntCode);
    await page.getByLabel('Container name').fill('Synthetic Container V1 ' + s);
    await page.getByLabel('Nominal capacity (optional)').fill('4.0');
    await page.getByLabel('Capacity unit (optional)').fill('mL');
    await page.getByLabel('Revision reason').fill('Initial container v1');
    await page.getByRole('button', { name: 'Save container draft' }).click();
    await expect(page.getByText(`Saved container ${cntCode} revision #1.`)).toBeVisible();

    await page.getByRole('button', { name: 'Specimens', exact: true }).click();
    await page.getByRole('button', { name: 'New specimen' }).click();
    await page.getByLabel(/Reusable container/).selectOption({ label: `${cntCode} · Synthetic Container V1 ${s} rev #1` });
    await page.getByLabel('Specimen code').fill(specCode);
    await page.getByLabel('Specimen type').fill('Synthetic Fluid');
    await page.getByLabel('Revision reason').fill('Pin container v1');
    await page.getByRole('button', { name: 'Save specimen draft' }).click();
    await expect(page.getByText(`Saved ${specCode} revision #1.`)).toBeVisible();

    // Steps 6-12: Configure single test TS1 + multi-parameter test TS2 (reuse PA, formula + preview, specimen, TAT, invalid error recovery)
    await openMaster(page, /Test Master/);
    await page.getByRole('row').filter({ hasText: test1Code }).getByRole('button', { name: 'Configure', exact: true }).click();
    await page.getByRole('button', { name: 'Choose reusable parameter' }).click();
    await page.getByLabel('Find reusable parameter').fill(param1Code);
    await page.getByRole('button', { name: new RegExp(`Add ${param1Code} .* revision #1`) }).click();
    await page.getByLabel('Revision reason (required, max 500 characters)').fill('Single test pinning PA #1');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved immutable draft revision #1/)).toBeVisible();
    await expect(page.getByText(new RegExp(`Pinned reusable parameter.*${param1Code} revision #1`))).toBeVisible();
    await expect(page.getByText(new RegExp(`Pinned reference configuration.*${refCode} revision #1`))).toBeVisible();
    await page.getByRole('button', { name: 'Back to test definitions' }).click();

    await page.getByRole('row').filter({ hasText: test2Code }).getByRole('button', { name: 'Configure', exact: true }).click();
    for (const pCode of [param1Code, param2Code]) {
      await page.getByRole('button', { name: 'Choose reusable parameter' }).click();
      await page.getByLabel('Find reusable parameter').fill(pCode);
      await page.getByRole('button', { name: new RegExp(`Add ${pCode} .* revision #1`) }).click();
    }
    await page.getByRole('button', { name: 'Add parameter', exact: true }).click();
    const outGroup = page.getByRole('group', { name: 'Parameter #3', exact: true });
    await outGroup.getByLabel('Parameter code').fill('CALC');
    await outGroup.getByLabel('Parameter label').fill('Synthetic Calc Output');
    await outGroup.getByLabel('Include optional unit').check();
    await outGroup.getByLabel('Unit code').fill('unit');
    await outGroup.getByLabel('Unit label').fill('Synthetic unit');
    // Step 20: invalid formula rejected and recovered
    await outGroup.getByLabel('Draft formula').fill('[NOPE]');
    await page.getByLabel('Revision reason (required, max 500 characters)').fill('Test multi draft');
    const badFormula = page.waitForResponse(r => r.request().method() === 'POST' && /\/drafts$/.test(r.url()));
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    expect((await badFormula).status()).toBe(400);
    await expect(page.getByText(/Draft structure was rejected/)).toBeVisible();
    await outGroup.getByLabel('Draft formula').fill(`[${param1Code}]`);
    await page.getByRole('button', { name: 'Choose reusable specimen' }).click();
    await page.getByLabel('Find reusable specimen').fill(specCode);
    await page.getByRole('button', { name: new RegExp(`Add specimen ${specCode} .* revision #1`) }).click();
    await page.getByLabel('Proposed turnaround start event').fill('SPECIMEN_RECEIVED');
    await page.getByLabel('Proposed end event').fill('REPORT_RELEASED');
    await page.getByLabel('Turnaround duration unit').selectOption('hours');
    await page.getByLabel('Target hours').fill('6');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved immutable draft revision #1/)).toBeVisible();
    await page.getByRole('button', { name: 'Inspect formulas and preview' }).click();
    await page.getByLabel(`Synthetic value for ${param1Code} (unit)`).fill('12.5000');
    await page.getByRole('button', { name: 'Run synthetic preview' }).click();
    await expect(page.locator('output')).toContainText('12.5000');
    await expect(page.getByText(new RegExp(`Pinned reusable container.*${cntCode} revision #1`))).toBeVisible();

    // Step 13: Create Commercial Package AND Clinical Profile using the same tests & reusable parameter
    await openMaster(page, /Package and Profile Master/);
    await page.getByRole('button', { name: 'Commercial Packages', exact: true }).click();
    await page.getByRole('button', { name: 'Create draft' }).click();
    await page.getByLabel('Package code (immutable)').fill(pkgCode);
    await page.getByLabel('Package name').fill('Synthetic Package ' + s);
    await page.getByLabel('Revision reason').fill('Initial synthetic package');
    const testSelect = page.getByLabel('Add test revision');
    await testSelect.selectOption({ label: `${test1Code} · Synthetic Single ${s} (rev #1)` });
    await page.getByRole('button', { name: 'Add test' }).click();
    await testSelect.selectOption({ label: `${test2Code} · Synthetic Multi ${s} (rev #1)` });
    await page.getByRole('button', { name: 'Add test' }).click();
    await page.getByRole('button', { name: 'Save package revision' }).click();
    await expect(page.getByText(/Saved package draft revision #1/i)).toBeVisible();

    await page.getByRole('button', { name: 'Clinical Profiles', exact: true }).click();
    await page.getByRole('button', { name: 'New clinical profile' }).click();
    await page.getByLabel('Profile code').fill(profileCode);
    await page.getByLabel('Profile name').fill('Synthetic Profile ' + s);
    await page.getByLabel('Section heading (optional)').fill('Integrated Panel Heading');
    await page.getByRole('button', { name: new RegExp(`\\+ ${test1Code}`) }).click();
    await page.getByRole('button', { name: new RegExp(`\\+ ${param2Code}`) }).click();
    await page.getByLabel('Revision reason').fill('Initial clinical profile');
    await page.getByRole('button', { name: 'Save clinical profile draft' }).click();
    await expect(page.getByText(/Saved clinical profile draft revision #1/)).toBeVisible();

    // Steps 14-15: Rate Master category, org default pricing, permitted branch price override
    await openMaster(page, /Rate Master/);
    await page.getByRole('button', { name: 'New category' }).click();
    await page.getByLabel('Category code').fill(rateCatCode);
    await page.getByLabel('Category name').fill('Walk-in ' + s);
    await page.getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText(`Category ${rateCatCode} created.`)).toBeVisible();

    await page.getByRole('button', { name: 'New schedule' }).click();
    await page.getByLabel('Schedule code').fill(orgRateCode);
    await page.getByLabel('Schedule name').fill('Org Rates ' + s);
    await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: `Walk-in ${s} (${rateCatCode} · CUSTOMER)` });
    await page.getByLabel('Currency label').fill('INR');
    await page.getByRole('button', { name: 'Create schedule' }).click();
    await expect(page.getByText(`Rate schedule ${orgRateCode} created.`)).toBeVisible();
    await page.getByLabel('Integrated Branch A1').check();
    await page.getByRole('button', { name: 'Bulk edit' }).click();
    await page.getByLabel(`Proposed amount for ${test1Code}`).fill('150.2500');
    await page.getByLabel(`Proposed amount for ${test2Code}`).fill('225.0000');
    await page.getByLabel(/Reason/i).first().fill('Initial org rates');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved draft revision #1/i)).toBeVisible();

    await page.getByRole('button', { name: 'New schedule' }).click();
    await page.getByLabel('Schedule scope').selectOption('BRANCH');
    await page.getByLabel('Schedule code').fill(brRateCode);
    await page.getByLabel('Schedule name').fill('Branch A1 Rates ' + s);
    await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: `Walk-in ${s} (${rateCatCode} · CUSTOMER)` });
    await page.getByLabel('Currency label').fill('INR');
    await page.getByRole('button', { name: 'Create schedule' }).click();
    await expect(page.getByText(`Rate schedule ${brRateCode} created.`)).toBeVisible();
    await page.getByRole('button', { name: 'Bulk edit' }).click();
    await page.getByLabel(`Proposed amount for ${test1Code}`).fill('130.5000');
    await page.getByLabel(/Reason/i).first().fill('Branch A1 override');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(new RegExp(`Saved draft revision #1 for ${brRateCode}`, 'i'))).toBeVisible();

    // Step 16: Discount Master definition
    await openMaster(page, /Billing Settings/);
    await page.getByRole('button', { name: 'New discount definition' }).click();
    await page.getByLabel('Code', { exact: true }).fill(discCode);
    await page.getByRole('combobox', { name: /^Kind/ }).selectOption('FIXED_AMOUNT');
    await page.getByLabel('Name', { exact: true }).fill('Integrated Fix ' + s);
    await page.getByLabel('Org default max value').fill('50.00');
    await page.getByLabel('Unit', { exact: true }).fill('INR');
    await page.getByRole('combobox', { name: /^Branch override policy/ }).selectOption('BOUNDED_REPLACEMENT');
    await page.getByLabel('Org max override ceiling (required)').fill('100.00');
    await page.getByRole('checkbox', { name: 'Integrated Branch A1' }).check();
    await page.getByLabel('Reason', { exact: true }).fill('Initial integrated discount');
    await page.getByRole('button', { name: 'Create discount' }).click();
    await expect(page.getByText(new RegExp(`Created discount definition ${discCode}`))).toBeVisible();

    // Step 17: Reopen saved commercial configuration (rates, package, discount)
    await openMaster(page, /Rate Master/);
    await page.getByRole('combobox', { name: 'Schedule', exact: true }).selectOption({ label: `${brRateCode} · Branch A1 Rates ${s} (Branch override · INR · rev #1)` });
    await page.getByRole('button', { name: /Entries & inheritance/i }).click();
    await expect(page.getByText('130.5000')).toBeVisible();
    await expect(page.getByText('225.0000')).toBeVisible();

    await openMaster(page, /Package and Profile Master/);
    await page.getByRole('button', { name: 'Commercial Packages', exact: true }).click();
    await expect(page.getByRole('cell', { name: pkgCode })).toBeVisible();

    await openMaster(page, /Billing Settings/);
    await expect(page.getByRole('cell', { name: discCode })).toBeVisible();

    // Steps 18-19 & Scenarios A/B: Revise Reference (#2), Parameter PA (#2), Container (#2) -> verify historical pins + explicit adoption!
    await openMaster(page, /Parameter Master/);
    await page.getByRole('button', { name: 'Reference Ranges', exact: true }).click();
    await page.getByRole('row').filter({ hasText: refCode }).getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Display text').fill('10.0 to 25.0 unit');
    await page.getByLabel('Upper bound', { exact: true }).fill('25.0');
    await page.getByLabel('Revision reason').fill('Update upper bound to 25');
    await page.getByRole('button', { name: 'Save reference draft' }).click();
    await expect(page.getByText(`Saved reference configuration ${refCode} revision #2.`)).toBeVisible();
    await page.getByRole('row').filter({ hasText: refCode }).getByRole('button', { name: 'Impact preview' }).click();
    await expect(page.getByText(new RegExp(`${param1Code}.*pinned ref #1.*newer ref #2`))).toBeVisible();
    await expect(page.getByText(new RegExp(`${test1Code}.*pinned ref #1.*newer ref #2`))).toBeVisible();

    // Revise reusable parameter PA to rev #2 (keeping TS1/TS2 pinned at #1!)
    await page.getByRole('button', { name: 'Parameters', exact: true }).click();
    await page.getByRole('row').filter({ hasText: param1Code }).getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Parameter label').fill('Synthetic Numeric V2 ' + s);
    await page.getByLabel('Revision reason').fill('Revise reusable parameter label');
    await page.getByRole('button', { name: 'Save parameter draft' }).click();
    await expect(page.getByText(`Saved ${param1Code} revision #2.`)).toBeVisible();

    await openMaster(page, /Specimen Master/);
    await page.getByRole('button', { name: 'Containers', exact: true }).click();
    await page.getByRole('row').filter({ hasText: cntCode }).getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Container name').fill('Synthetic Container V2 ' + s);
    await page.getByLabel('Revision reason').fill('Revise container name');
    await page.getByRole('button', { name: 'Save container draft' }).click();
    await expect(page.getByText(`Saved container ${cntCode} revision #2.`)).toBeVisible();
    await page.getByRole('row').filter({ hasText: cntCode }).getByRole('button', { name: 'Usage' }).click();
    await expect(page.getByText(new RegExp(`${specCode}.*pinned container #1.*newer #2`))).toBeVisible();

    // Explicitly adopt latest reusable revisions on TS1 via new draft revision #2
    await openMaster(page, /Test Master/);
    await page.getByRole('row').filter({ hasText: test1Code }).getByRole('button', { name: 'Configure' }).click();
    await page.getByRole('button', { name: 'View snapshot' }).click();
    await expect(page.getByText(new RegExp(`Pinned reusable parameter.*${param1Code} revision #1 \\(newer #2 available\\)`))).toBeVisible();
    await expect(page.getByText(new RegExp(`Pinned reference configuration.*${refCode} revision #1 \\(newer #2 available\\)`))).toBeVisible();
    await page.getByRole('button', { name: 'Adopt latest reusable revisions in new draft' }).click();
    await page.getByLabel('Revision reason (required, max 500 characters)').fill('Explicitly adopt PA #2 and ref #2');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved immutable draft revision #2/)).toBeVisible();

    // Scenario B: Confirm TS2 retains container #1 and explicitly adopt container #2 via new draft revision #2
    await page.getByRole('button', { name: 'Back to test definitions' }).click();
    await page.getByRole('row').filter({ hasText: test2Code }).getByRole('button', { name: 'Configure' }).click();
    await page.getByRole('button', { name: 'View snapshot' }).click();
    await expect(page.getByText(new RegExp(`Pinned reusable container.*${cntCode} revision #1 \\(newer #2 available\\)`))).toBeVisible();
    await page.getByRole('button', { name: 'Adopt latest reusable revisions in new draft' }).click();
    await page.getByLabel('Revision reason (required, max 500 characters)').fill('Explicitly adopt container #2');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved immutable draft revision #2/)).toBeVisible();
  } finally {
    await masterCtx.close();
  }

  // =========================================================================
  // Step 21: Unauthorized employee access rejection (p5-staff)
  // =========================================================================
  const staffCtx = await browser.newContext({ baseURL });
  const staffPage = await staffCtx.newPage();
  try {
    await signIn(staffPage, baseURL, 'p5-staff', password, 'Integrated Branch A1', undefined, false);
    await expect(staffPage.getByRole('button', { name: 'Masters', exact: true })).toHaveCount(0);
    await expect(staffPage.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
    const statuses = await staffPage.evaluate(async () => {
      const me = await (await fetch('/api/v1/me')).json();
      const h = { 'X-Context-Revision': me.contextRevision };
      return Promise.all([
        fetch('/api/v1/catalog/references', { headers: h }).then(r => r.status),
        fetch('/api/v1/catalog/containers', { headers: h }).then(r => r.status),
        fetch('/api/v1/catalog/turnaround-settings', { headers: h }).then(r => r.status),
        fetch('/api/v1/billing/settings', { headers: h }).then(r => r.status),
      ]);
    });
    expect(statuses).toEqual([403, 403, 403, 403]);
  } finally {
    await staffCtx.close();
  }

  // =========================================================================
  // Step 22: Cross-tenant isolation (Org B on localhost)
  // =========================================================================
  const orgBCtx = await browser.newContext({ baseURL: orgBUrl });
  const orgBPage = await orgBCtx.newPage();
  try {
    await signIn(orgBPage, orgBUrl, 'p5-orgb', password, 'Isolated Branch B1', ':p5orgb', false);
    const orgBLeak = await orgBPage.evaluate(async () => {
      const me = await (await fetch('/api/v1/me')).json();
      const h = { 'X-Context-Revision': me.contextRevision };
      const [refs, cnts, tat, bill] = await Promise.all([
        fetch('/api/v1/catalog/references', { headers: h }).then(r => r.json()),
        fetch('/api/v1/catalog/containers', { headers: h }).then(r => r.json()),
        fetch('/api/v1/catalog/turnaround-settings', { headers: h }).then(r => r.json()),
        fetch('/api/v1/billing/settings', { headers: h }).then(r => r.json()),
      ]);
      return { refs: refs.length, cnts: cnts.length, tat: tat.effective.source, bill: bill.effective.source };
    });
    expect(orgBLeak).toEqual({ refs: 0, cnts: 0, tat: 'UNRESOLVED', bill: 'UNRESOLVED' });
  } finally {
    await orgBCtx.close();
  }

  // =========================================================================
  // Scenarios E -> C -> D: D-7 grants 4 new codes with fresh MFA, exercises C & D, then revokes!
  // =========================================================================
  const ownerCtx = await browser.newContext({ baseURL });
  const ownerPage = await ownerCtx.newPage();
  const settingsCtx = await browser.newContext({ baseURL });
  const settingsPage = await settingsCtx.newPage();
  try {
    await signIn(ownerPage, baseURL, 'p5-owner', password, 'Integrated Branch A1', ':p5owner');
    // Re-verify fresh TOTP via auth/reauth (context selection clears login TOTP)
    await ownerPage.getByRole('button', { name: 'Administration', exact: true }).click();
    await ownerPage.getByRole('button', { name: 'Employees', exact: true }).click();
    await ownerPage.getByRole('row').filter({ hasText: 'Phase 5 Settings Target' }).getByRole('button', { name: /Manage Access/i }).click();
    await ownerPage.getByRole('button', { name: 'Re-verify MFA' }).click();
    await ownerPage.getByLabel('Password', { exact: true }).fill(password);
    await ownerPage.getByLabel('Authenticator code').fill(totp(password, ':p5owner', 1));
    await ownerPage.getByRole('button', { name: 'Verify MFA' }).click();
    await expect(ownerPage.getByText(/Authenticator verified for 5 minutes/i)).toBeVisible();

    // Confirm the 4 new Decision A/B codes start UNASSIGNED and grant them using owner's bounded D-7 authority
    const preAndGrant = await ownerPage.evaluate(async () => {
      const me = await (await fetch('/api/v1/me')).json();
      const emps = await (await fetch('/api/v1/employees', { headers: { 'X-Context-Revision': me.contextRevision } })).json();
      const target = emps.items.find((e: { displayName: string }) => e.displayName === 'Phase 5 Settings Target');
      const effBefore = await (await fetch(`/api/v1/access/employees/${target.id}/effective`, {
        headers: { 'X-Context-Revision': me.contextRevision },
      })).json();
      const hadAnyBefore = effBefore.permissions.some((p: { code: string; effectiveAllowed: boolean }) =>
        p.effectiveAllowed && ['turnaround.read', 'turnaround.manage', 'billing.settings.read', 'billing.settings.manage'].includes(p.code));
      const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).token;
      const br1 = me.scopes.find((sc: { branchName: string }) => sc.branchName === 'Integrated Branch A1').branchId;
      const br2 = me.scopes.find((sc: { branchName: string }) => sc.branchName === 'Integrated Branch A2').branchId;
      // Protected permission billing.settings.manage without protectedMode MUST fail closed.
      const unprotectedAttempt = await fetch(`/api/v1/access/employees/${target.id}/grants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Context-Revision': me.contextRevision, 'X-CSRF-TOKEN': csrf, 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ code: 'billing.settings.manage', branchId: null, protectedMode: false, reason: 'Should fail without protectedMode' }),
      });
      if (unprotectedAttempt.ok) throw new Error('billing.settings.manage succeeded without protectedMode!');
      for (const scopeBranch of [null, br1, br2]) {
        for (const code of ['turnaround.read', 'turnaround.manage', 'billing.settings.read', 'billing.settings.manage']) {
          const res = await fetch(`/api/v1/access/employees/${target.id}/grants`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Context-Revision': me.contextRevision, 'X-CSRF-TOKEN': csrf, 'Idempotency-Key': crypto.randomUUID() },
            body: JSON.stringify({ code, branchId: scopeBranch, protectedMode: code === 'billing.settings.manage', reason: 'Scenario E D-7 assignment' }),
          });
          if (!res.ok) throw new Error(`Grant ${code} failed: ${res.status} ${await res.text()}`);
        }
      }
      return { hadAnyBefore, unprotectedStatus: unprotectedAttempt.status };
    });
    expect(preAndGrant.hadAnyBefore).toBe(false);
    expect([400, 403, 422]).toContain(preAndGrant.unprotectedStatus);

    // Scenario C: Turnaround Settings org default, branch A1 override, branch A2 retains inheritance, restore inheritance
    await signIn(settingsPage, baseURL, 'p5-settings', password, 'Integrated Branch A1', ':p5settings');
    await settingsPage.getByRole('button', { name: 'Settings', exact: true }).click();
    await settingsPage.getByRole('button', { name: 'Turnaround settings' }).click();
    await settingsPage.getByLabel('Duration', { exact: true }).fill('24');
    await settingsPage.getByLabel('Change reason').fill('Initial org turnaround default');
    await settingsPage.getByRole('button', { name: 'Save organization turnaround default' }).click();
    await expect(settingsPage.getByText(/Saved organization turnaround default revision #1/)).toBeVisible();

    await settingsPage.getByLabel('Branch duration').fill('12');
    await settingsPage.getByLabel('Override reason').fill('Branch A1 target');
    await settingsPage.getByRole('button', { name: 'Save branch turnaround override' }).click();
    await expect(settingsPage.getByText(/Saved Integrated Branch A1 turnaround override revision #1/)).toBeVisible();
    await expect(settingsPage.getByText(/Source: BRANCH_OVERRIDE/)).toBeVisible();

    // Verify Branch A2 retains ORGANIZATION_DEFAULT while Branch A1 has BRANCH_OVERRIDE
    const a2Source = await settingsPage.evaluate(async () => {
      const me = await (await fetch('/api/v1/me')).json();
      const br2 = me.scopes.find((sc: { branchName: string }) => sc.branchName === 'Integrated Branch A2').branchId;
      const ws = await (await fetch(`/api/v1/catalog/turnaround-settings?branchId=${br2}`, {
        headers: { 'X-Context-Revision': me.contextRevision },
      })).json();
      return ws.effective.source;
    });
    expect(a2Source).toBe('ORGANIZATION_DEFAULT');

    await settingsPage.getByLabel('Reason to restore inheritance').fill('Return to org default');
    await settingsPage.getByRole('button', { name: 'Restore organization inheritance' }).click();
    await expect(settingsPage.getByText(/Restored organization turnaround inheritance/)).toBeVisible();

    // Scenario D: Generic Billing Settings + fresh MFA + branch override + reopen + history + non-operational simulation
    await settingsPage.getByRole('button', { name: '← Settings' }).click();
    await settingsPage.getByRole('button', { name: 'Billing settings' }).click();
    await settingsPage.getByRole('button', { name: 'Verify MFA for writes' }).click();
    await settingsPage.getByLabel('Password', { exact: true }).fill(password);
    await settingsPage.getByLabel('Authenticator code').fill(totp(password, ':p5settings', 1));
    await settingsPage.getByRole('button', { name: 'Verify MFA' }).click();
    await expect(settingsPage.getByText(/Fresh MFA verified/)).toBeVisible();

    await settingsPage.getByLabel('Permit branch-level billing settings overrides').check();
    await settingsPage.getByLabel('Tax code').fill('EXEMPT');
    await settingsPage.getByLabel('Tax label').fill('Synthetic Exempt Category');
    await settingsPage.getByRole('button', { name: 'Add tax category' }).click();
    await settingsPage.getByLabel('Code', { exact: true }).fill('UPI');
    await settingsPage.getByLabel('Label', { exact: true }).fill('UPI Draft');
    await settingsPage.getByRole('button', { name: 'Add payment method' }).click();
    await settingsPage.getByLabel('Change reason (required)').fill('Initial billing settings draft');
    await settingsPage.getByRole('button', { name: 'Save organization billing settings' }).click();
    await expect(settingsPage.getByText(/Saved organization billing settings revision #1/)).toBeVisible();

    await settingsPage.getByLabel('Estimate note (optional)').fill('Branch A1 synthetic note');
    await settingsPage.getByLabel('Change reason (required)').fill('Branch A1 billing override');
    await settingsPage.getByRole('button', { name: 'Save Integrated Branch A1 billing override' }).click();
    await expect(settingsPage.getByText(/Saved Integrated Branch A1 billing settings override revision #1/)).toBeVisible();
    await settingsPage.getByRole('button', { name: '← Settings' }).click();
    await settingsPage.getByRole('button', { name: 'Billing settings' }).click();
    await expect(settingsPage.getByText(/Effective scope for Integrated Branch A1: BRANCH_OVERRIDE/)).toBeVisible();
    await expect(settingsPage.getByText(/#1: INR override · Branch A1 billing override/)).toBeVisible();

    await settingsPage.getByLabel('Payment method code').fill('UPI');
    await settingsPage.getByLabel('Tax category code').fill('EXEMPT');
    await settingsPage.getByLabel('Sample decimal amount (echo only)').fill('250.7500');
    await settingsPage.getByRole('button', { name: 'Run non-operational simulation' }).click();
    await expect(settingsPage.getByText(/Non-operational/)).toBeVisible();
    await expect(settingsPage.getByText('250.7500', { exact: true })).toBeVisible();
    await expect(settingsPage.getByText(/Q08_TAX_BASIS_AND_INCLUSIVE_EXCLUSIVE_UNRESOLVED/)).toBeVisible();

    // Scenario E: immediate revocation check! Capture settings session context before revocation.
    const preRevoke = await settingsPage.evaluate(async () => ({
      contextRevision: (await (await fetch('/api/v1/me')).json()).contextRevision,
      csrf: (await (await fetch('/api/v1/auth/csrf')).json()).token,
    }));
    await ownerPage.evaluate(async () => {
      const me = await (await fetch('/api/v1/me')).json();
      const emps = await (await fetch('/api/v1/employees', { headers: { 'X-Context-Revision': me.contextRevision } })).json();
      const target = emps.items.find((e: { displayName: string }) => e.displayName === 'Phase 5 Settings Target');
      const eff = await (await fetch(`/api/v1/access/employees/${target.id}/effective`, {
        headers: { 'X-Context-Revision': me.contextRevision },
      })).json();
      const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).token;
      for (const g of eff.individualGrants.filter((x: { code: string; active: boolean }) => x.code === 'billing.settings.manage' && x.active)) {
        const res = await fetch(`/api/v1/access/grants/${g.id}/revoke`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Context-Revision': me.contextRevision, 'X-CSRF-TOKEN': csrf, 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({ expectedVersion: g.version, protectedMode: true, reason: 'Immediate revocation check' }),
        });
        if (!res.ok) throw new Error(`Revoke failed: ${res.status} ${await res.text()}`);
      }
    });

    const postRevokeStatus = await settingsPage.evaluate(async ({ contextRevision, csrf }) => {
      const res = await fetch('/api/v1/billing/settings/organization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Context-Revision': contextRevision, 'X-CSRF-TOKEN': csrf, 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          expectedRevision: 1, branchOverrideAllowed: false, reason: 'Should fail post-revoke',
          settings: {
            currencyCode: 'INR', paymentMethods: [],
            paymentWorkflow: { allowSplitPaymentDraft: false, requireReferenceForNonCash: false, allowPartialPaymentDraft: false },
            taxCategories: [], billingWorkflow: { allowDraftDiscountReference: false },
            linkedRateCategoryIds: [], linkedDiscountDefinitionIds: [],
          },
        }),
      });
      return res.status;
    }, preRevoke);
    expect([401, 403, 409]).toContain(postRevokeStatus);
  } finally {
    await ownerCtx.close();
    await settingsCtx.close();
  }
});

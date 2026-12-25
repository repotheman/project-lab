import { expect, test } from '@playwright/test';

test.describe.configure({ timeout: 150_000 });

test('reusable parameter drafts stay pinned across tests and reject unauthorized access', async ({ page, browser, baseURL }) => {
  const password = process.env.LAB_TEST_PASSWORD;
  if (!password) throw new Error('Seed the isolated browser test stack');
  const suffix = Date.now().toString().slice(-7);
  const sharedCode = 'PAR' + suffix;
  const textCode = 'TXT' + suffix;
  const specimenCode = 'SP' + suffix;
  const department = 'DP' + suffix;
  const departmentName = 'Synthetic department ' + suffix;

  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-catalog');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
  await page.getByText('Open workspace').click();

  async function master(name: RegExp) {
    await page.getByRole('button', { name: 'Masters', exact: true }).click();
    await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name }).click();
  }
  await master(/Department Master/);
  await page.getByLabel('Department code').fill(department);
  await page.getByLabel('Department name').fill(departmentName);
  await page.getByRole('button', { name: 'Add department' }).click();
  await expect(page.getByText(`Department ${department} created.`)).toBeVisible();
  await page.getByRole('button', { name: 'Back to workspace' }).click();
  await master(/Parameter Master/);
  await page.getByRole('button', { name: 'New parameter' }).click();
  await page.getByLabel('Parameter code').fill(sharedCode);
  await page.getByLabel('Parameter label').fill('Synthetic measured input');
  await page.getByLabel('Short name').fill('Input');
  await page.getByLabel('Report display name').fill('Synthetic display');
  await page.getByLabel('Decimal display precision').fill('3');
  await page.getByLabel('Include optional unit').check();
  await page.getByLabel('Unit code').fill('unit');
  await page.getByLabel('Unit label').fill('Synthetic unit');
  await page.getByRole('button', { name: /Add range/ }).click();
  await page.getByLabel('Proposed criteria').fill('Synthetic reference fixture');
  await page.getByLabel('Display text').fill('Synthetic reference interval');
  await page.getByLabel('Lower bound (exact decimal)').fill('1.2500');
  await page.getByLabel('Lower boundary').selectOption('true');
  await page.getByLabel('Upper bound (exact decimal)').fill('2.5000');
  await page.getByLabel('Upper boundary').selectOption('false');
  await page.getByLabel('Revision reason').fill('Synthetic reusable numeric input');
  await page.getByRole('button', { name: 'Save parameter draft' }).click();
  await expect(page.getByText(`Saved ${sharedCode} revision #1.`)).toBeVisible();
  await page.getByRole('button', { name: 'New parameter' }).click();
  await page.getByLabel('Parameter code').fill(textCode);
  await page.getByLabel('Parameter label').fill('Synthetic text input');
  await page.getByLabel('Result kind').selectOption('DESCRIPTIVE');
  await page.getByLabel('Revision reason').fill('Synthetic reusable text input');
  await page.getByRole('button', { name: 'Save parameter draft' }).click();
  await expect(page.getByText(`Saved ${textCode} revision #1.`)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Specimen Master/ }).click();
  await page.getByRole('button', { name: 'New specimen' }).click();
  await page.getByLabel('Specimen code').fill(specimenCode);
  await page.getByLabel('Specimen type').fill('Synthetic specimen');
  await page.getByLabel('Container type').fill('Synthetic container');
  await page.getByLabel('Collection quantity').fill('1.2500');
  await page.getByLabel('Quantity unit').fill('synthetic');
  await page.getByLabel('Handling notes').fill('Synthetic handling note');
  await page.getByLabel('Revision reason').fill('Reusable synthetic specimen');
  await page.getByRole('button', { name: 'Save specimen draft' }).click();
  await expect(page.getByText(`Saved ${specimenCode} revision #1.`)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Test Master/ }).click();

  async function addTest(code: string, multi: boolean) {
    await page.getByLabel('Test code').fill(code);
    await page.getByLabel('Test name').fill('Synthetic ' + code);
    await page.getByLabel('Department').nth(1).selectOption({ label: `${departmentName} (${department})` });
    await page.getByRole('button', { name: 'Add inactive test' }).click();
    await page.getByRole('button', { name: 'Configure ' + code, exact: true }).click();
    for (const parameterCode of multi ? [sharedCode, textCode] : [sharedCode]) {
      await page.getByRole('button', { name: 'Choose reusable parameter' }).click();
      await page.getByLabel('Find reusable parameter').fill(parameterCode);
      await page.getByRole('button', { name: new RegExp(`Add ${parameterCode} .* revision #1`) }).click();
    }
    await page.getByLabel('Revision reason (required, max 500 characters)').fill('Pin synthetic reusable parameters');
    if (multi) {
      await page.getByRole('button', { name: 'Add parameter', exact: true }).click();
      const output = page.getByRole('group', { name: 'Parameter #3', exact: true });
      await output.getByLabel('Parameter code').fill('OUT');
      await output.getByLabel('Parameter label').fill('Synthetic calculated output');
      await output.getByLabel('Include optional unit').check();
      await output.getByLabel('Unit code').fill('unit');
      await output.getByLabel('Unit label').fill('Synthetic unit');
      await output.getByLabel('Draft formula').fill('[MISSING]');
      const rejection = page.waitForResponse(response => response.request().method() === 'POST' &&
        /\/api\/v1\/catalog\/tests\/[^/]+\/drafts$/.test(response.url()));
      await page.getByRole('button', { name: 'Save new draft revision' }).click();
      expect((await rejection).status()).toBe(400);
      await expect(page.getByText(/Draft structure was rejected/)).toBeVisible();
      await output.getByLabel('Draft formula').fill(`[${sharedCode}]`);
      await page.getByRole('button', { name: 'Choose reusable specimen' }).click();
      await page.getByLabel('Find reusable specimen').fill(specimenCode);
      await page.getByRole('button', { name: new RegExp(`Add specimen ${specimenCode} .* revision #1`) }).click();
      await page.getByLabel('Proposed turnaround start event').fill('Synthetic start');
      await page.getByLabel('Proposed end event').fill('Synthetic end');
      await page.getByLabel('Turnaround duration unit').selectOption('hours');
      await page.getByLabel('Target hours').fill('2');
    }
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved immutable draft revision #1/)).toBeVisible();
    if (multi) {
      await page.getByRole('button', { name: 'Inspect formulas and preview' }).click();
      await expect(page.getByText(new RegExp(`OUT · unit · Inputs ${sharedCode}`))).toBeVisible();
      await page.getByLabel(`Synthetic value for ${sharedCode} (unit)`).fill('1.2500');
      await page.getByRole('button', { name: 'Run synthetic preview' }).click();
      await expect(page.locator('output')).toContainText('1.2500');
      await expect(page.getByText('Pinned reusable specimen')).toBeVisible();
      await expect(page.getByText('Handling Synthetic handling note')).toBeVisible();
      await expect(page.getByText(/Synthetic start.*Synthetic end.*2 hours/)).toBeVisible();
    }
    await page.getByRole('button', { name: 'Back to test definitions' }).click();
  }
  await addTest('ONE' + suffix, false);
  await addTest('MULTI' + suffix, true);
  await page.getByRole('button', { name: 'Back to workspace' }).click();
  await master(/Parameter Master/);
  await page.getByLabel('Search parameters').fill(sharedCode);
  const shared = page.getByRole('row').filter({ hasText: sharedCode });
  await shared.getByRole('button', { name: 'Usage' }).click();
  await expect(page.getByText(new RegExp(`ONE${suffix} .* uses parameter revision #1`))).toBeVisible();
  await expect(page.getByText(new RegExp(`MULTI${suffix} .* uses parameter revision #1`))).toBeVisible();
  await shared.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Lower bound (exact decimal)')).toHaveValue('1.2500');
  await page.getByLabel('Parameter label').fill('Revised synthetic measured input');
  await page.getByLabel('Revision reason').fill('Second revision for historical pin check');
  await page.getByRole('button', { name: 'Save parameter draft' }).click();
  await expect(page.getByText(`Saved ${sharedCode} revision #2.`)).toBeVisible();
  await shared.getByRole('button', { name: 'History' }).click();
  await expect(page.getByText(/Revision #1 · Synthetic measured input/)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Specimen Master/ }).click();
  await page.getByLabel('Search specimens').fill(specimenCode);
  await page.getByRole('row').filter({ hasText: specimenCode }).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Collection quantity')).toHaveValue('1.2500');
  await page.getByLabel('Container type').fill('Revised synthetic container');
  await page.getByLabel('Revision reason').fill('Second revision for specimen pin check');
  await page.getByRole('button', { name: 'Save specimen draft' }).click();
  await expect(page.getByText(`Saved ${specimenCode} revision #2.`)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Test Master/ }).click();
  await page.getByRole('row').filter({ hasText: 'MULTI' + suffix }).getByRole('button', { name: 'Configure' }).click();
  await expect(page.getByLabel('Container (optional)')).toHaveValue('Synthetic container');
  await expect(page.getByLabel('Turnaround duration unit')).toHaveValue('hours');
  await expect(page.getByLabel('Target hours')).toHaveValue('2');
  await page.getByRole('button', { name: 'Back to test definitions' }).click();
  await page.getByRole('row').filter({ hasText: 'ONE' + suffix }).getByRole('button', { name: 'Configure' }).click();
  await expect(page.getByText('Pinned reusable parameter · Synthetic measured input. Definition fields are saved in Parameter Master.')).toBeVisible();
  await expect(page.getByText(/Pinned reusable parameter · Revised/)).toHaveCount(0);

  const staff = await browser.newContext({ baseURL });
  try {
    const staffPage = await staff.newPage();
    await staffPage.goto('/login');
    await staffPage.getByLabel('Username').fill('browser-test');
    await staffPage.getByLabel('Password', { exact: true }).fill(password);
    await staffPage.getByRole('button', { name: 'Sign in' }).click();
    await staffPage.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
    await staffPage.getByText('Open workspace').click();
    await expect(staffPage.getByRole('heading', { name: 'Test branch 1' })).toBeVisible();
    await expect(staffPage.getByRole('button', { name: 'Masters', exact: true })).toHaveCount(0);
    const denied = await staffPage.evaluate(async () => {
      const session = await (await fetch('/api/v1/me')).json();
      return Promise.all(['parameters', 'specimens'].map(async path => (await fetch('/api/v1/catalog/' + path, {
        headers: { 'X-Context-Revision': session.contextRevision },
      })).status));
    });
    expect(denied).toEqual([403, 403]);
  } finally {
    await staff.close();
  }
});

import { expect, test } from '@playwright/test';

const EXACT_LOWER = '12345678901234567890.0050';
const EXACT_UPPER = '12345678901234567890.9950';

test('live catalog draft round trip preserves exact high-precision decimals and revision history', async ({
  page,
}) => {
  const password = process.env.LAB_TEST_PASSWORD;
  const unexpectedDialogs: string[] = [];
  page.on('dialog',async dialog=>{
    unexpectedDialogs.push(dialog.message());
    await dialog.dismiss();
  });
  if (!password) {
    throw new Error('LAB_TEST_PASSWORD is required; run against the seeded disposable stack');
  }

  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-catalog');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
  await page.getByText('Open workspace').click();
  await page.getByRole('button', { name: 'Masters', exact: true }).click();
  await page.getByRole('navigation',{name:'Masters areas'}).getByRole('button',{name:/Department Master/}).click();
  await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();

  const suffix = Date.now().toString().slice(-6);
  const deptCode = 'd' + suffix;
  const upperDeptCode = deptCode.toUpperCase();
  const deptName = 'Synthetic Draft Dept ' + suffix;
  await page.getByLabel('Department code').fill(deptCode);
  await page.getByLabel('Department name').fill(deptName);
  await page.getByRole('button', { name: 'Add department' }).click();
  await expect(page.getByText(`Department ${upperDeptCode} created.`)).toBeVisible();

  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  const testCode = 'sd' + suffix;
  const upperTestCode = testCode.toUpperCase();
  const testName = 'Synthetic Decimal Test ' + suffix;
  await page.getByLabel('Test code').fill(testCode);
  await page.getByLabel('Test name').fill(testName);
  await page.getByLabel('Department').nth(1).selectOption({ label: `${deptName} (${upperDeptCode})` });
  await page.getByRole('button', { name: 'Add inactive test' }).click();
  await expect(page.getByText(`Test ${upperTestCode} created as inactive draft.`)).toBeVisible();

  const row = page.getByRole('row').filter({ hasText: upperTestCode });
  await row.getByRole('button', { name: 'Drafts' }).click();
  await expect(page.getByText('Draft — unavailable for clinical use')).toBeVisible();

  await page.getByLabel('Revision reason (required, max 500 characters)').fill('Exact decimal round-trip verification');
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByLabel('Parameter code').fill('dec_param');
  await page.getByLabel('Parameter label').fill('Synthetic Decimal Parameter');
  await page.getByLabel('Short name (optional)').fill('Fixture short');
  await page.getByLabel('Report label (optional)').fill('Fixture heading');
  await page.getByRole('button',{name:'Add specimen'}).click();
  await page.getByLabel('Material').fill('Synthetic material');
  await page.getByLabel('Collection quantity').fill('1.2500');
  await page.getByLabel('Quantity unit').fill('synthetic');
  await page.getByRole('button', { name: 'Add range' }).click();
  await page.getByLabel('Proposed criteria').fill('Synthetic precision group');
  await page.getByLabel('Display text').fill('Fixture exact range');
  await page.getByLabel('Lower bound (exact decimal)').fill(EXACT_LOWER);
  await page.getByLabel('Lower boundary').selectOption('true');
  await page.getByLabel('Upper bound (exact decimal)').fill(EXACT_UPPER);
  await page.getByLabel('Upper boundary').selectOption('false');

  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Saved immutable draft revision #1/i)).toBeVisible();

  // Leave and reopen history from the live server to prove persistence & read-path precision.
  await page.getByRole('button', { name: 'Back to test definitions' }).click();
  expect(unexpectedDialogs).toEqual([]);
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Drafts' }).click();
  await expect(page.getByText('Exact decimal round-trip verification')).toBeVisible();

  await page.getByRole('button', { name: 'View snapshot' }).click();
  await expect(page.getByText('Revision #1 (immutable snapshot)')).toBeVisible();
  await expect(page.getByText(`${EXACT_LOWER} (inclusive)`)).toBeVisible();
  await expect(page.getByText(`${EXACT_UPPER} (exclusive)`)).toBeVisible();

  await expect(
    page.getByRole('button', { name: /approve|publish|activate|submit for review|return|withdraw|price/i }),
  ).toHaveCount(0);
  await page.getByRole('button',{name:'Back to test definitions'}).click();
  await row.getByRole('button',{name:'Duplicate'}).click();
  await expect(page.getByText(/Copy configuration from revision #1/)).toBeVisible();
  const copiedCode='COPY'+suffix;
  await page.getByLabel('Test code').fill(upperTestCode);
  await page.getByRole('button',{name:'Create duplicate'}).click();
  await expect(page.getByText(/Duplicate code or record changed/)).toBeVisible();
  await expect(page.getByLabel('Test name')).toHaveValue(testName);
  await page.getByLabel('Test code').fill(copiedCode);
  await page.getByLabel('Test name').fill('Synthetic copy '+suffix);
  await page.getByRole('button',{name:'Create duplicate'}).click();
  await page.getByRole('button',{name:'Configure '+copiedCode,exact:true}).click();
  await expect(page.getByLabel('Short name (optional)')).toHaveValue('Fixture short');
  await expect(page.getByLabel('Lower bound (exact decimal)')).toHaveValue(EXACT_LOWER);
  await expect(page.getByLabel('Collection quantity')).toHaveValue('1.2500');
  await page.getByLabel('Revision reason (required, max 500 characters)').fill('Synthetic update');
  await page.getByLabel('Report label (optional)').fill('Updated fixture');
  await page.getByRole('button',{name:'Save new draft revision'}).click();
  await expect(page.getByText(/Saved immutable draft revision #2/i)).toBeVisible();
  await page.getByRole('button',{name:'Back to test definitions'}).click();
  await page.getByLabel('Search tests').fill(copiedCode);
  await page.getByRole('row').filter({hasText:copiedCode}).getByRole('button',{name:'Configure',exact:true}).click();
  await expect(page.getByLabel('Report label (optional)')).toHaveValue('Updated fixture');
  await page.getByRole('button',{name:'Back to test definitions'}).click();
  await page.getByLabel('Search tests').fill(upperTestCode);
  await row.getByRole('button',{name:'Configure',exact:true}).click();
  await expect(page.getByLabel('Report label (optional)')).toHaveValue('Fixture heading');
});

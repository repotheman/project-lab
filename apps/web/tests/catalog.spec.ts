import { expect, test } from '@playwright/test';

test('catalog manager creates, edits departments and inactive tests', async ({ page }) => {
  const password = process.env.LAB_TEST_PASSWORD;
  if (!password) throw new Error('Seed the isolated browser project');
  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-catalog');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
  await page.getByText('Open workspace').click();
  await page.getByRole('button', { name: 'Catalog', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();

  const suffix = Date.now().toString().slice(-6);
  const deptCode = 'h' + suffix;
  const upperDeptCode = deptCode.toUpperCase();
  await page.getByLabel('Department code').fill(deptCode);
  await page.getByLabel('Department name').fill('Hematology ' + suffix);
  await page.getByRole('button', { name: 'Add department' }).click();
  await expect(page.getByText(`Department ${upperDeptCode} created.`)).toBeVisible();
  await expect(page.getByRole('cell', { name: upperDeptCode, exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  const testCode = 'cbc' + suffix;
  const upperTestCode = testCode.toUpperCase();
  await page.getByLabel('Test code').fill(testCode);
  await page.getByLabel('Test name').fill('Complete Blood Count ' + suffix);
  await page.getByLabel('Department').nth(1).selectOption({ label: `Hematology ${suffix} (${upperDeptCode})` });
  await page.getByRole('button', { name: 'Add inactive test' }).click();
  await expect(page.getByText(`Test ${upperTestCode} created as inactive draft.`)).toBeVisible();
  await expect(page.getByText('Inactive (awaiting approval)').first()).toBeVisible();
});

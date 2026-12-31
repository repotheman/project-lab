import { expect, test } from '@playwright/test';

test('protected route, validation and recovery screen', async ({ page }) => {
  await page.goto('/workspace');
  await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter your username.')).toBeVisible();
  await page.getByText('Forgot password?').click();
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText('Enter your recovery code.')).toBeVisible();
  await page.getByText('Back to sign in').click();
  await expect(page.getByLabel('Username')).toBeVisible();
});

test('real staff session, switch, lock, resume and logout', async ({ page }) => {
  const password = process.env.LAB_TEST_PASSWORD;
  if (!password) throw new Error('Seed a disposable browser stack per README');
  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
  await page.getByText('Open workspace').click();
  await expect(page.getByRole('heading', { name: 'Test branch 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Administration' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Patients', exact: true })).toHaveCount(0);
  await page.getByText('Change location').click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 2' });
  await page.getByText('Open workspace').click();
  await expect(page.getByRole('heading', { name: 'Test branch 2' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Signed in as Test Employee')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Patients', exact: true })).toBeVisible();
  await page.getByText('Lock workstation').click();
  await expect(page.getByText('Workstation locked')).toBeVisible();
  await expect(page.getByText('Test Employee', { exact: false })).toHaveCount(0);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Test branch 2' })).toBeVisible();
  // The session broadcast refreshes this tab too. Wait for that navigation
  // before issuing an independent reload to verify logout persistence.
  await Promise.all([
    page.waitForEvent('framenavigated', frame => frame === page.mainFrame()),
    page.getByRole('button', { name: 'Sign out' }).click(),
  ]);
  await page.waitForLoadState('load');
  await expect(page.getByLabel('Username')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible();
  // Permit only the approved non-sensitive appearance key (`labbuddy-theme`); forbid all other storage.
  const storage = await page.evaluate(() => ({
    sessionLength: sessionStorage.length,
    unexpectedLocalKeys: Object.keys(localStorage).filter(k => k !== 'labbuddy-theme'),
    themeValue: localStorage.getItem('labbuddy-theme'),
  }));
  expect(storage.sessionLength).toBe(0);
  expect(storage.unexpectedLocalKeys).toEqual([]);
  if (storage.themeValue !== null) {
    expect(['light', 'dark', 'system']).toContain(storage.themeValue);
  }
});

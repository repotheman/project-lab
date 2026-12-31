import { expect, test } from '@playwright/test';

test('auth screens render crisp contrast, validation, reset toggle, and protect workspace routes', async ({ page }) => {
  await page.goto('/workspace/reception');
  await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible();

  const signInBtn = page.getByRole('button', { name: 'Sign in' });
  await expect(signInBtn).toBeVisible();
  const colors = await signInBtn.evaluate(el => {
    const s = getComputedStyle(el);
    return { color: s.color, bg: s.backgroundColor };
  });
  expect(colors.bg).toBe('rgb(0, 0, 0)');
  expect(colors.color).toBe('rgb(255, 255, 255)');

  await signInBtn.click();
  await expect(page.getByText('Enter your username.')).toBeVisible();

  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible();
  await page.getByRole('button', { name: 'Show new password' }).click();
  await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
});

test('authenticated sidebar collapse, routing, back/forward, refresh, and branch switch', async ({ page }) => {
  const password = process.env.LAB_TEST_PASSWORD;
  test.skip(!password, 'Requires a disposable fixture with LAB_TEST_PASSWORD');

  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-test');
  await page.getByLabel('Password', { exact: true }).fill(password!);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 2' });
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Test branch 2' })).toBeVisible();

  await page.getByRole('button', { name: 'Patients', exact: true }).click();
  await expect(page).toHaveURL(/\/workspace\/patients$/);
  await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/workspace\/patients$/);
  await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/workspace$/);

  await page.goForward();
  await expect(page).toHaveURL(/\/workspace\/patients$/);
  await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/workspace$/);

  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();

  await page.goto('/workspace/employees');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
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

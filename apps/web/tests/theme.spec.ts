import { expect, test } from '@playwright/test';

test('theme defaults to light, switches immediately, persists, syncs across tabs, supports system mode, and keeps storage clean', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();

  await page.goto('/login');
  await expect(page.getByRole('radiogroup', { name: 'Color theme' })).toBeVisible();

  // Default for new users with no saved preference is Light.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('radio', { name: 'Light theme' })).toHaveAttribute('aria-checked', 'true');

  // Switch while typing into login form without losing input.
  await page.getByLabel('Username').fill('unsaved-employee');
  await page.getByRole('radio', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.getByLabel('Username')).toHaveValue('unsaved-employee');

  // Check computed contrast-appropriate dark styles on Sign in button (retryable past 150ms transition).
  const signInBtn = page.getByRole('button', { name: 'Sign in' });
  await expect(signInBtn).toHaveCSS('background-color', 'rgb(245, 245, 245)');
  await expect(signInBtn).toHaveCSS('color', 'rgb(17, 17, 17)');

  // Persists across refresh with zero theme flash (init script applies before paint).
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'Dark theme' })).toHaveAttribute('aria-checked', 'true');

  // Cross-tab synchronization.
  const tab2 = await context.newPage();
  await tab2.goto('/login');
  await expect(tab2.locator('html')).toHaveAttribute('data-theme', 'dark');
  await tab2.getByRole('radio', { name: 'Light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Keyboard navigation inside ThemeToggle radiogroup.
  const lightRadio = page.getByRole('radio', { name: 'Light theme' });
  await lightRadio.focus();
  await lightRadio.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Dark theme' })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('radio', { name: 'Dark theme' }).press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'System theme' })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // System mode reacts to OS color-scheme preference.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // Print media always resets color-scheme to light with white background.
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  const printStyle = await page.evaluate(() => {
    const s = getComputedStyle(document.body);
    return { colorScheme: s.colorScheme, bg: s.backgroundColor };
  });
  expect(printStyle.colorScheme).toBe('light');
  expect(printStyle.bg).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ media: 'screen', colorScheme: 'light' });

  // Only the approved non-sensitive appearance key is stored.
  const storage = await page.evaluate(() => ({
    sessionLength: sessionStorage.length,
    localKeys: Object.keys(localStorage),
    themeValue: localStorage.getItem('labbuddy-theme'),
  }));
  expect(storage.sessionLength).toBe(0);
  expect(storage.localKeys).toEqual(['labbuddy-theme']);
  expect(storage.themeValue).toBe('system');

  await context.close();
});

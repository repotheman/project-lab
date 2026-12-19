import { expect, test } from '@playwright/test';

test('shows the real readiness response and supports keyboard refresh', async ({ page }) => {
  const ready = page.waitForResponse('**/api/v1/health');
  await page.goto('/');
  const response = await ready;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'UP' });
  expect(response.headers()['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  await expect(page.getByRole('status')).toHaveText('Connected');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Check again' })).toBeFocused();
  const refreshed = page.waitForResponse('**/api/v1/health');
  await page.keyboard.press('Enter');
  const second = await refreshed;
  expect(second.ok()).toBeTruthy();
  expect(second.headers()['x-correlation-id']).not.toBe(response.headers()['x-correlation-id']);
});

test('reports a readiness outage without displaying infrastructure details', async ({ page }) => {
  await page.route('**/api/v1/health', route => route.fulfill({
    status: 503, json: { status: 'DOWN', detail: 'private connection details' },
  }));
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('Connection unavailable');
  await expect(page.getByText('private connection details')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check again' })).toBeEnabled();
});

test('fails closed on an invalid response and can recover', async ({ page }) => {
  await page.route('**/api/v1/health', route => route.fulfill({ json: { status: 'UNKNOWN' } }), { times: 1 });
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('Connection unavailable');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByRole('status')).toHaveText('Connected');
});

test('proxy denies internal and operator routes and protects other API paths', async ({ request }) => {
  for (const path of ['/internal/live', '/internal/openapi', '/api/v1/organizations', '/api/v1/auth/recovery']) {
    expect((await request.get(path)).status()).toBe(404);
  }
  const response = await request.get('/api/v1/patients');
  expect(response.status()).toBe(401);
  expect((await response.json()).correlationId).toBe(response.headers()['x-correlation-id']);
});

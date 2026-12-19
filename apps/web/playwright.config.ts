import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  // The owner test changes the shared lab's grant revision, invalidating concurrent staff sessions.
  workers: 1,
  use: {
    baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:8080',
    channel: process.env.BROWSER_CHANNEL || undefined,
  },
  forbidOnly: !!process.env.CI,
  reporter: 'list',
});

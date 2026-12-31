import { defineConfig } from '@playwright/test';

const ORIGIN = 'http://localhost:3100';

export default defineConfig({
  testDir: 'e2e',
  // Every test starts by emptying the one shared test database.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: ORIGIN,
    browserName: 'chromium',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run e2e:server',
    url: `${ORIGIN}/api/health`,
    timeout: 120_000,
    // Lets the server stop the pipeline and delete its files.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    env: { VITE_USE_MOCK: 'false' },
  },
});

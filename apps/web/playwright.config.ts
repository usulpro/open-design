import { defineConfig, devices } from '@playwright/test';

/**
 * E2E loop: boots the real core service with the mock LLM provider (hermetic —
 * no API key, no network) plus the Vite dev server, then drives the real UI.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  // Generation mutates shared core state; keep e2e serial for determinism.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @open-design/core dev',
      cwd: '../..',
      url: 'http://localhost:8787/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        LLM_PROVIDER: 'mock',
        PORT: '8787',
        DATA_DIR: '.artifacts/e2e-data',
      },
    },
    {
      command: 'pnpm dev',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

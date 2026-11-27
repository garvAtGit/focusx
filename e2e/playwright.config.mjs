import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) throw new Error('Release E2E tests may only target the isolated local app');

export default defineConfig({
  testDir: '.', testMatch: 'release.spec.mjs', fullyParallel: false, workers: 1,
  retries: 0, timeout: 60000, reporter: [['list'], ['html', { open: 'never', outputFolder: 'scratch/playwright-report' }]],
  outputDir: 'scratch/playwright-results',
  use: { baseURL, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});

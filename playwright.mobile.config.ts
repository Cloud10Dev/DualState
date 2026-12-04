import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const tempRoot = mkdtempSync(join(tmpdir(), 'dualstate-mobile-e2e-'));

export default defineConfig({
  testDir: './tests',
  testMatch: 'mobile-*.spec.ts',
  outputDir: './test-results/mobile',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://127.0.0.1:3100',
    browserName: 'chromium',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    },
    screenshot: 'on',
    video: 'off',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node --experimental-strip-types apps/api/src/server.ts',
    url: 'http://127.0.0.1:3100/api/health',
    reuseExistingServer: true,
    env: {
      DUALSTATE_DATA: join(tempRoot, 'data'),
      DUALSTATE_PORT: '3100',
      DUALSTATE_WEB_ROOT: resolve('apps/web/dist'),
      DUALSTATE_REQUESTS_PER_MINUTE: '1200',
    },
  },
});

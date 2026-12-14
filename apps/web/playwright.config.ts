import { defineConfig, devices } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const proxySecret = randomBytes(32).toString('base64url');
const webOrigin =
  process.env.E2E_HTTPS === 'true'
    ? 'https://localhost:3000'
    : 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: webOrigin,
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chrome',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
    { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
  ],
  webServer: [
    {
      command: 'pnpm exec tsx scripts/e2e-server.ts',
      cwd: '../api',
      url: 'http://localhost:4000/api/v1/health',
      reuseExistingServer: false,
      timeout: 120_000,
      env: { WEB_PROXY_SECRET: proxySecret, E2E_WEB_ORIGIN: webOrigin },
    },
    {
      command:
        process.env.E2E_PROD === 'true'
          ? 'pnpm exec next start -p 3000'
          : process.env.E2E_HTTPS === 'true'
            ? 'pnpm exec next dev --experimental-https -p 3000'
            : 'pnpm exec next dev -p 3000',
      url: `${webOrigin}/login`,
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { WEB_PROXY_SECRET: proxySecret, API_URL: 'http://localhost:4000' },
    },
  ],
});

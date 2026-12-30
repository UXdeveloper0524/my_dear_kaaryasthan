import { defineConfig, devices } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const proxySecret = randomBytes(32).toString('base64url');
const webPort = process.env.E2E_WEB_PORT ?? '3000';
const apiPort = process.env.E2E_API_PORT ?? '4000';
const apiOrigin = `http://localhost:${apiPort}`;
const webOrigin = `${process.env.E2E_HTTPS === 'true' ? 'https' : 'http'}://localhost:${webPort}`;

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
      url: `${apiOrigin}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        WEB_PROXY_SECRET: proxySecret,
        E2E_WEB_ORIGIN: webOrigin,
        E2E_API_PORT: apiPort,
      },
    },
    {
      command:
        process.env.E2E_PROD === 'true'
          ? `pnpm exec next start -p ${webPort}`
          : process.env.E2E_HTTPS === 'true'
            ? `pnpm exec next dev --experimental-https -p ${webPort}`
            : `pnpm exec next dev -p ${webPort}`,
      url: `${webOrigin}/login`,
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        WEB_PROXY_SECRET: proxySecret,
        API_URL: apiOrigin,
        E2E_TEST: 'true',
      },
    },
  ],
});

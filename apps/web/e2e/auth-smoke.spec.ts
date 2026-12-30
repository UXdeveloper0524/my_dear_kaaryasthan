import { expect, test } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';

const outbox = resolve(process.cwd(), '../api/.dev-outbox/e2e');

test('register, verify, sign in and sign out with secure cookies', async ({
  page,
  context,
}) => {
  const cspErrors: string[] = [];
  page.on('console', (entry) => {
    if (
      entry.type() === 'error' &&
      entry.text().includes('Content Security Policy')
    )
      cspErrors.push(entry.text());
  });
  const email = `stop1-${randomUUID()}@example.test`;
  const password = 'A long unique test passphrase 2026!';
  const before = new Set(await readdir(outbox));
  const register = await page.goto('/register');
  expect(register?.headers()['content-security-policy']).toContain(
    "'strict-dynamic'",
  );
  expect(register?.headers()['content-security-policy']).toContain(
    "frame-ancestors 'none'",
  );
  expect(register?.headers()['cache-control']).toContain('no-store');
  await page.getByLabel('Name').fill('Stop One Tester');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status')).toContainText('sent the next step');

  let message = '';
  await expect
    .poll(
      async () => {
        for (const file of await readdir(outbox)) {
          if (before.has(file)) continue;
          const row = JSON.parse(
            await readFile(resolve(outbox, file), 'utf8'),
          ) as { to: string; text: string };
          if (row.to === email) {
            message = row.text;
            return true;
          }
        }
        return false;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  const link = message.match(/https?:\/\/[^\s]+/)?.[0];
  expect(link).toContain('/verify-email#token=');
  const verify = await page.goto(link!);
  expect(verify?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByRole('status')).toContainText('email is verified');

  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Your workspace' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Theme' }).click();
  await expect(page.getByRole('menuitem', { name: 'Dark' })).toBeVisible();
  await page.keyboard.press('Escape');
  if (process.env.E2E_PROD === 'true') expect(cspErrors).toEqual([]);
  const cookies = await context.cookies();
  for (const name of [
    '__Secure-kaaryasthan-access',
    '__Secure-kaaryasthan-refresh',
  ]) {
    const cookie = cookies.find((entry) => entry.name === name);
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');
  }
  const access = cookies.find(
    (entry) => entry.name === '__Secure-kaaryasthan-access',
  )!;
  await context.addCookies([{ ...access, value: '', expires: 1 }]);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Your workspace' }),
  ).toBeVisible();
  expect(
    (await context.cookies()).find((entry) => entry.name === access.name)
      ?.value,
  ).toBeTruthy();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(
    (await context.cookies()).some(
      (entry) => entry.name === '__Secure-kaaryasthan-access',
    ),
  ).toBe(false);
});

test('auth layout fits mobile, tablet and desktop and has no axe violations', async ({
  page,
}) => {
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus-visible')).toBeVisible();
  const report = await new AxeBuilder({ page }).analyze();
  expect(report.violations).toEqual([]);
});

test('two tabs share one refresh and broadcast logout', async ({
  page,
  context,
}) => {
  test.skip(
    process.env.E2E_PROD === 'true',
    'The refresh probe page returns 404 in production builds.',
  );
  const email = `tabs-${randomUUID()}@example.test`;
  const password = 'A long unique test passphrase 2026!';
  const before = new Set(await readdir(outbox));
  await page.goto('/register');
  await page.getByLabel('Name').fill('Two Tab Tester');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status')).toContainText('sent the next step');

  let link = '';
  await expect
    .poll(async () => {
      for (const file of await readdir(outbox)) {
        if (before.has(file)) continue;
        const message = JSON.parse(
          await readFile(resolve(outbox, file), 'utf8'),
        ) as { to: string; text: string };
        if (message.to === email) {
          link = message.text.match(/https?:\/\/[^\s]+/)?.[0] ?? '';
          return !!link;
        }
      }
      return false;
    })
    .toBe(true);
  await page.goto(link);
  await expect(page.getByRole('status')).toContainText('email is verified');
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Your workspace' }),
  ).toBeVisible();

  await page.goto('/e2e-refresh');
  const second = await context.newPage();
  await second.goto('/e2e-refresh');
  const access = (await context.cookies()).find(
    (cookie) => cookie.name === '__Secure-kaaryasthan-access',
  );
  expect(access).toBeDefined();
  await context.addCookies([{ ...access!, value: '', expires: 1 }]);

  let refreshes = 0;
  const countRefresh = (request: { url(): string; method(): string }) => {
    if (
      request.method() === 'POST' &&
      request.url().endsWith('/api/v1/auth/refresh')
    )
      refreshes++;
  };
  const unexpectedNavigations: string[] = [];
  for (const tab of [page, second]) {
    tab.on('request', countRefresh);
    tab.on('framenavigated', (frame) => {
      if (
        frame === tab.mainFrame() &&
        /\/(login|renew)(\?|$)/.test(frame.url())
      )
        unexpectedNavigations.push(frame.url());
    });
  }
  await Promise.all([
    page.getByRole('button', { name: 'Check session' }).click(),
    second.getByRole('button', { name: 'Check session' }).click(),
  ]);
  await expect(page.locator('output')).toHaveText('authenticated');
  await expect(second.locator('output')).toHaveText('authenticated');
  expect(refreshes).toBe(1);
  expect(unexpectedNavigations).toEqual([]);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(second).toHaveURL(/\/login$/);
});

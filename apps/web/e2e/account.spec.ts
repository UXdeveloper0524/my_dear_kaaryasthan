import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  authenticator,
  createOrganization,
  mailedLink,
  newEmail,
  password,
  register,
  signUp,
  submitLogin,
} from './support';

async function expectAccessible(page: Page) {
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveClass(colorScheme);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations, colorScheme).toEqual([]);
  }
  const size = page.viewportSize()!;
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: size.height });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize(size);
}

test('resets a forgotten password once', async ({ page }) => {
  const email = newEmail('reset');
  const changed = 'Another long unique passphrase 2027!';
  await register(page, email);
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(
    page.getByRole('heading', { name: 'Reset your password' }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('sent a reset link');

  const link = await mailedLink(email, '/reset-password');
  const response = await page.goto(link);
  expect(response?.headers()['referrer-policy']).toBe('no-referrer');
  expect(response?.headers()['content-security-policy']).toContain('nonce-');
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel('New password', { exact: true }).fill(changed);
  await page.getByLabel('Repeat new password').fill('something else');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByText('The passwords don’t match.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Repeat new password').fill(changed);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('status')).toContainText('password is changed');

  await page.goto('/login');
  await submitLogin(page, email);
  await expect(page.getByText('password is incorrect')).toBeVisible();
  await submitLogin(page, email, changed);
  await expect(
    page.getByRole('heading', { name: 'Your workspace' }),
  ).toBeVisible();

  await page.goto(link);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Repeat new password').fill(password);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByText('invalid or expired')).toBeVisible();
});

test('sets up, uses and turns off two-factor authentication', async ({
  page,
}) => {
  const email = newEmail('mfa');
  await signUp(page, email);
  await page.goto('/settings/security');
  await page.getByLabel('Current password').fill('not the password');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('That password is incorrect.')).toBeVisible();
  await page.getByLabel('Current password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  const key = await page.locator('.setup-key').textContent();
  const nextCode = authenticator(key!.replaceAll(' ', ''));
  await expectAccessible(page);
  await page.getByLabel('Authenticator code').fill(await nextCode());
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.locator('.recovery-codes li')).toHaveCount(10);
  const [recovery] = await page.locator('.recovery-codes li').allTextContents();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'I’ve saved my codes' }).click();
  await expect(
    page.getByRole('heading', { name: 'Replace recovery codes' }),
  ).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await submitLogin(page, email);
  await expect(
    page.getByRole('heading', { name: 'Enter your security code' }),
  ).toBeFocused();
  await expectAccessible(page);
  await page.getByLabel('Authenticator code').fill(await nextCode());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your workspace' }),
  ).toBeVisible();

  await page.goto('/settings/security');
  const disable = page.getByRole('region', {
    name: 'Turn off two-factor authentication',
  });
  await disable.getByLabel('Current password').fill(password);
  await disable.getByRole('button', { name: 'Use a recovery code' }).click();
  await disable.getByLabel('Recovery code').fill(recovery!.toLowerCase());
  await disable.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByText('authentication is off.')).toBeVisible();
});

test('creates and switches organizations', async ({ page }) => {
  const suffix = Date.now().toString(36) + test.info().project.name;
  await signUp(page, newEmail('org'));
  await expect(page.getByText('not in an organization yet')).toBeVisible();
  await expectAccessible(page);
  await createOrganization(page, `First ${suffix}`);
  await page.goto('/organizations/new');
  await page.getByLabel('Organization name').fill('Different name');
  await page.getByLabel('Web address').fill(`first-${suffix}`);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByText('That web address is taken.')).toBeVisible();
  await expectAccessible(page);
  await createOrganization(page, `Second ${suffix}`);
  await page.getByRole('button', { name: /^Switch organization/ }).click();
  await page.getByRole('menuitemradio', { name: `First ${suffix}` }).click();
  await expect(
    page.getByRole('button', { name: `Current: First ${suffix}` }),
  ).toBeVisible();
});

test('invites a person who signs in to accept', async ({ page, browser }) => {
  const name = `Team ${Date.now().toString(36)}${test.info().project.name}`;
  const invited = newEmail('invited');
  await signUp(page, newEmail('owner'));
  await createOrganization(page, name);
  // There is no invite screen yet, so the owner calls the API directly.
  const status = await page.evaluate(async (email) => {
    const get = async (path: string) =>
      (await (await fetch(`/api/v1${path}`)).json()).data;
    const { csrfToken } = await get('/auth/csrf');
    const { items } = await get('/roles?limit=100');
    const role = items.find(
      (item: { builtInKey: string }) => item.builtInKey === 'Member',
    );
    const response = await fetch('/api/v1/invitations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ email, roleId: role.id }),
    });
    return response.status;
  }, invited);
  expect(status).toBe(202);
  const link = await mailedLink(invited, '/invitations/accept');

  await page.goto(link);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page.getByText('No new organization was added.')).toBeVisible();

  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    ignoreHTTPSErrors: true,
  });
  const guest = await context.newPage();
  await register(guest, invited);
  await guest.goto(link);
  await expect(guest).toHaveURL(/\/invitations\/accept$/);
  await expect(guest.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expectAccessible(guest);
  await guest.getByRole('button', { name: 'Sign in' }).click();
  await expect(guest).toHaveURL(/\/login\?returnTo=[^#]*$/);
  await submitLogin(guest, invited);
  await guest.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(guest.getByText(`You’ve joined ${name}.`)).toBeVisible();
  await guest.getByRole('button', { name: `Open ${name}` }).click();
  await expect(
    guest.getByRole('button', { name: `Current: ${name}` }),
  ).toBeVisible();
  await context.close();
});

test('returns to the requested page after signing in', async ({ page }) => {
  const email = newEmail('return');
  await register(page, email);
  await page.goto('/settings/security');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fsettings%2Fsecurity$/);
  await submitLogin(page, email);
  await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible();
});

test('Malayalam pages fit a phone', async ({ page, context }) => {
  await signUp(page, newEmail('malayalam'));
  await context.addCookies([
    { name: 'NEXT_LOCALE', value: 'ml', url: new URL('/', page.url()).href },
  ]);
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of [
    '/',
    '/organizations/new',
    '/settings/security',
    '/login',
    '/register',
    '/forgot-password',
    `/reset-password#token=${'a'.repeat(43)}`,
  ]) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ml');
    await expect(page.locator('.auth-card')).toBeVisible();
    const tooWide = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll('.auth-card, .auth-card *'),
      ]
        .filter(
          (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => el.outerHTML.slice(0, 120)),
    );
    expect.soft(tooWide, path).toEqual([]);
  }
});

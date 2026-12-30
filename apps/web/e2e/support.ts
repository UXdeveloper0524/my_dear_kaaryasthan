import { expect, type Page } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const outbox = resolve(process.cwd(), '../api/.dev-outbox/e2e');
export const password = 'A long unique test passphrase 2026!';
export const newEmail = (label: string) =>
  `${label}-${randomUUID()}@example.test`;

/** Waits for the emailed link to a page. Each test uses its own address. */
export async function mailedLink(email: string, path: string) {
  let link = '';
  await expect
    .poll(
      async () => {
        for (const file of await readdir(outbox)) {
          const message = await readFile(resolve(outbox, file), 'utf8')
            .then((text) => JSON.parse(text) as { to: string; text: string })
            .catch(() => null);
          const found =
            message?.to === email &&
            message.text.match(/https?:\/\/[^\s]+/)?.[0];
          if (found && found.includes(`${path}#token=`)) link = found;
        }
        return link;
      },
      { timeout: 15_000 },
    )
    .not.toBe('');
  return link;
}

export async function register(page: Page, email: string) {
  await page.goto('/register');
  await page.getByLabel('Name').fill('Account Tester');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status')).toContainText('sent the next step');
  await page.goto(await mailedLink(email, '/verify-email'));
  await expect(page.getByRole('status')).toContainText('email is verified');
}

export async function submitLogin(
  page: Page,
  email: string,
  secret = password,
) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function signUp(page: Page, email: string) {
  await register(page, email);
  await page.goto('/login');
  await submitLogin(page, email);
  await expect(
    page.getByRole('heading', { name: 'Your workspace' }),
  ).toBeVisible();
}

export async function createOrganization(page: Page, name: string) {
  await page.goto('/organizations/new');
  await page.getByLabel('Organization name').fill(name);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(
    page.getByRole('button', { name: `Current: ${name}` }),
  ).toBeVisible();
}

/** Generates codes for increasing time steps, since the API rejects replays. */
export function authenticator(base32: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...base32]
    .map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)),
  );
  let last = 0;
  return async () => {
    const untilNext = 30_000 - (Date.now() % 30_000);
    if (untilNext < 5_000)
      await new Promise((done) => setTimeout(done, untilNext + 100));
    const now = Math.floor(Date.now() / 30_000);
    last = Math.max(last + 1, now - 1);
    expect(last).toBeLessThanOrEqual(now + 1);
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(last));
    const digest = createHmac('sha1', key).update(counter).digest();
    const value = digest.readUInt32BE(digest[19]! & 15) & 0x7fffffff;
    return String(value % 1_000_000).padStart(6, '0');
  };
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { randomBytes } from 'node:crypto';
import messages from '../../../messages/en.json';
import { VerifyEmail } from './verify-email';

vi.mock('@/lib/api/client', () => ({
  apiRequest: vi.fn().mockResolvedValue({ data: { verified: true } }),
}));
import { apiRequest } from '@/lib/api/client';

afterEach(() => vi.clearAllMocks());

describe('email verification', () => {
  it('removes the URL fragment before posting the token', async () => {
    const token = randomBytes(32).toString('base64url');
    history.replaceState(null, '', `/verify-email#token=${token}`);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <VerifyEmail />
      </NextIntlClientProvider>,
    );
    expect(window.location.hash).toBe('');
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        '/auth/verify-email',
        expect.anything(),
        {
          method: 'POST',
          body: JSON.stringify({ token }),
        },
      ),
    );
    expect(await screen.findByText(/email is verified/i)).toBeVisible();
  });
});

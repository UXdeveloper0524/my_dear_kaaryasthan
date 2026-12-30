import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, navigationTarget, renderWithMessages } from '@/test/render';
import { LoginForm } from './login-form';

vi.mock('@/lib/api/client', () => ({ apiRequest: vi.fn() }));
import { apiRequest } from '@/lib/api/client';

const assign = vi.fn();
beforeEach(() => {
  history.replaceState(null, '', '/login');
  vi.stubGlobal('location', navigationTarget(assign));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function reachChallenge() {
  const user = userEvent.setup();
  vi.mocked(apiRequest).mockResolvedValueOnce({
    data: { mfaRequired: true, challengeToken: 'challenge' },
  });
  renderWithMessages(<LoginForm />);
  await user.type(screen.getByLabelText('Email address'), 'a@example.test');
  await user.type(screen.getByLabelText('Password'), 'a password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(
    await screen.findByRole('heading', { name: 'Enter your security code' }),
  ).toHaveFocus();
  return user;
}

it('completes a second factor and carries an invitation back', async () => {
  history.replaceState(
    null,
    '',
    '/login?returnTo=%2Finvitations%2Faccept#token=invite',
  );
  const user = await reachChallenge();
  expect(window.location.hash).toBe('');
  vi.mocked(apiRequest).mockResolvedValueOnce({ data: {} });
  await user.type(screen.getByLabelText('Authenticator code'), '123 456');
  await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
  expect(apiRequest).toHaveBeenLastCalledWith(
    '/auth/2fa/challenge',
    expect.anything(),
    {
      method: 'POST',
      body: JSON.stringify({
        challengeToken: 'challenge',
        factor: 'totp',
        code: '123456',
      }),
    },
  );
  expect(assign).toHaveBeenCalledWith('/invitations/accept#token=invite');
});

it('does not spend an attempt on a malformed code', async () => {
  const user = await reachChallenge();
  await user.type(screen.getByLabelText('Authenticator code'), '123');
  await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Check the code');
  expect(apiRequest).toHaveBeenCalledTimes(1);
});

it('returns to sign in when the challenge has expired', async () => {
  const user = await reachChallenge();
  vi.mocked(apiRequest).mockRejectedValueOnce(apiError('INVALID_TOKEN'));
  await user.type(screen.getByLabelText('Authenticator code'), '123456');
  await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('expired');
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

it('ignores an off-site return address', async () => {
  history.replaceState(null, '', '/login?returnTo=%2F%2Fevil.example');
  const user = await reachChallenge();
  vi.mocked(apiRequest).mockResolvedValueOnce({ data: {} });
  await user.type(screen.getByLabelText('Authenticator code'), '123456');
  await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
  expect(assign).toHaveBeenCalledWith('/');
});

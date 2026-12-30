import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, navigationTarget, renderWithMessages } from '@/test/render';
import { AcceptInvitation } from './accept-invitation';

vi.mock('@/lib/api/client', () => ({ apiRequest: vi.fn() }));
vi.mock('@/features/organizations/api', () => ({
  listOrganizations: vi.fn(),
  openOrganization: vi.fn(),
}));
import { apiRequest } from '@/lib/api/client';
import { listOrganizations } from '@/features/organizations/api';

const acme = {
  id: 'a',
  name: 'Acme',
  slug: 'acme',
  branding: { logoUrl: null, primaryColor: null },
};
const assign = vi.fn();
beforeEach(() => {
  history.replaceState(null, '', '/invitations/accept#token=invite');
  vi.stubGlobal('location', navigationTarget(assign));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const signedIn = () =>
  vi
    .mocked(apiRequest)
    .mockResolvedValue({ data: { user: { email: 'a@example.test' } } });

it('confirms joining only when a new organization appears', async () => {
  signedIn();
  vi.mocked(listOrganizations)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([acme]);
  renderWithMessages(<AcceptInvitation />);
  expect(window.location.hash).toBe('');
  await userEvent.click(
    await screen.findByRole('button', { name: 'Accept invitation' }),
  );
  expect(await screen.findByText('You’ve joined Acme.')).toBeVisible();
});

it('does not claim success when the generic response changed nothing', async () => {
  signedIn();
  vi.mocked(listOrganizations).mockResolvedValue([acme]);
  renderWithMessages(<AcceptInvitation />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'Accept invitation' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'No new organization was added',
  );
});

it('sends signed-out visitors to sign in with the invitation', async () => {
  vi.mocked(apiRequest).mockRejectedValue(apiError('UNAUTHORIZED'));
  renderWithMessages(<AcceptInvitation />);
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
  expect(assign).toHaveBeenCalledWith(
    '/login?returnTo=%2Finvitations%2Faccept#token=invite',
  );
});

it('explains an incomplete link', async () => {
  history.replaceState(null, '', '/invitations/accept');
  renderWithMessages(<AcceptInvitation />);
  expect(await screen.findByRole('alert')).toHaveTextContent('incomplete');
  expect(apiRequest).not.toHaveBeenCalled();
});

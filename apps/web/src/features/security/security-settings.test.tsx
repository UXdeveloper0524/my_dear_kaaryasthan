import { afterEach, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, renderWithMessages } from '@/test/render';
import { SecuritySettings } from './security-settings';

vi.mock('@/lib/api/client', () => ({ apiRequest: vi.fn() }));
import { apiRequest } from '@/lib/api/client';

afterEach(() => vi.resetAllMocks());
const codes = Array.from(
  { length: 10 },
  (_, i) => `ABCD-EFGH-IJKL-MNO${'ABCDEFGHIJ'[i]}`,
);

it('turns on two-factor authentication and shows the codes once', async () => {
  const user = userEvent.setup();
  renderWithMessages(<SecuritySettings initialEnabled={false} />);
  vi.mocked(apiRequest).mockResolvedValueOnce({
    data: { otpauthUri: 'otpauth://totp/a?secret=ABCDEFGH&issuer=K' },
  });
  await user.type(screen.getByLabelText('Current password'), 'secret');
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByText('ABCD EFGH')).toBeVisible();
  expect(screen.getByTitle('QR code for your authenticator app')).toBeTruthy();

  vi.mocked(apiRequest).mockRejectedValueOnce(apiError('INVALID_MFA_CODE'));
  await user.type(screen.getByLabelText('Authenticator code'), '000000');
  await user.click(screen.getByRole('button', { name: 'Turn on' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('didn’t work');

  vi.mocked(apiRequest).mockResolvedValueOnce({
    data: { enabled: true, recoveryCodes: codes },
  });
  await user.type(screen.getByLabelText('Authenticator code'), '123456');
  await user.click(screen.getByRole('button', { name: 'Turn on' }));
  expect(await screen.findByText(codes[9]!)).toBeVisible();
  await user.click(screen.getByRole('button', { name: /saved my codes/ }));
  expect(screen.queryByText(codes[9]!)).toBeNull();
  expect(screen.getByText('Two-factor authentication is on.')).toBeVisible();
});

it('replaces recovery codes and turns the factor off', async () => {
  const user = userEvent.setup();
  renderWithMessages(<SecuritySettings initialEnabled />);
  vi.mocked(apiRequest).mockResolvedValueOnce({
    data: { recoveryCodes: codes, remainingCount: 10 },
  });
  const replace = within(
    screen.getByRole('region', { name: 'Replace recovery codes' }),
  );
  await user.type(replace.getByLabelText('Current password'), 'secret');
  await user.type(replace.getByLabelText('Authenticator code'), '123456');
  await user.click(replace.getByRole('button', { name: 'Create new codes' }));
  expect(await screen.findByText(codes[0]!)).toBeVisible();
  await user.click(screen.getByRole('button', { name: /saved my codes/ }));

  vi.mocked(apiRequest).mockResolvedValueOnce({ data: { enabled: false } });
  const disable = within(
    screen.getByRole('region', { name: 'Turn off two-factor authentication' }),
  );
  await user.type(disable.getByLabelText('Current password'), 'secret');
  await user.click(
    disable.getByRole('button', { name: 'Use a recovery code' }),
  );
  await user.type(disable.getByLabelText('Recovery code'), codes[0]!);
  await user.click(disable.getByRole('button', { name: 'Turn off' }));
  expect(
    await screen.findByText('Two-factor authentication is off.'),
  ).toBeVisible();
});

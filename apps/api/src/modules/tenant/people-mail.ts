import { readEnv } from '../../config/env.js';
import type { MailMessage } from '../../lib/auth-mailer.js';

function plain(value: string) {
  return value.replace(/[\r\n\x00-\x1f<>]/g, ' ').replaceAll('&', '&amp;');
}
export function invitationMessage(
  to: string,
  organizationName: string,
  token: string,
): MailMessage {
  const env = readEnv();
  if (!env.WEB_PUBLIC_URL)
    throw new Error('WEB_PUBLIC_URL is required for invitations');
  const url = new URL('/invitations/accept', env.WEB_PUBLIC_URL);
  if (env.NODE_ENV === 'production' && url.protocol !== 'https:')
    throw new Error('Invitation URL requires HTTPS');
  url.hash = `token=${encodeURIComponent(token)}`;
  return {
    to,
    subject: 'Invitation to Kaaryasthan',
    text: `You were invited to ${plain(organizationName)}. Open ${url.toString()}`,
  };
}
export const roleChangeNotice = {
  template: 'membership-role-changed',
  subject: 'Your Kaaryasthan role changed',
  text: 'Your organization role was changed. Sign in to review your access.',
} as const;
export function membershipStatusNotice(status: 'active' | 'deactivated') {
  return {
    template:
      status === 'active' ? 'membership-reactivated' : 'membership-deactivated',
    subject: 'Kaaryasthan membership update',
    text: 'Your organization membership status changed. Sign in to review your access.',
  };
}
export const ownershipTransferNotice = {
  template: 'ownership-transfer',
  subject: 'Kaaryasthan ownership transfer',
  text: 'Organization ownership was transferred. Sign in to review your access.',
} as const;

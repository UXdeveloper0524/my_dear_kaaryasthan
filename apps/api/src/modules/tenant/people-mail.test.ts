import { afterEach, describe, expect, it } from 'vitest';
import {
  invitationMessage,
  membershipStatusNotice,
  ownershipTransferNotice,
  roleChangeNotice,
} from './people-mail.js';

afterEach(() => {
  delete process.env.WEB_PUBLIC_URL;
});
describe('4b-1 mail templates', () => {
  it('builds the invitation from WEB_PUBLIC_URL with a fragment and escaped plain name', () => {
    process.env.WEB_PUBLIC_URL = 'https://app.example.test';
    const message = invitationMessage(
      'recipient@example.test',
      'Alpha <Team>\nIgnore',
      'secret-token',
    );
    const url = new URL(message.text.split(' ').at(-1)!);
    expect(url.origin).toBe('https://app.example.test');
    expect(url.search).toBe('');
    expect(url.hash).toBe('#token=secret-token');
    expect(message.text).toContain('Alpha  Team  Ignore');
  });
  it('keeps non-invitation templates free of tokens', () => {
    for (const notice of [
      roleChangeNotice,
      membershipStatusNotice('deactivated'),
      ownershipTransferNotice,
    ]) {
      expect(JSON.stringify(notice)).not.toMatch(/token|password|secret/i);
    }
  });
});

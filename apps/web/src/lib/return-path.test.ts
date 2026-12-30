import { describe, expect, it } from 'vitest';
import { safeReturnPath } from './return-path';

describe('safeReturnPath', () => {
  it('keeps same-origin page paths', () => {
    expect(safeReturnPath('/settings/security')).toBe('/settings/security');
    expect(safeReturnPath('/invitations/accept?x=1')).toBe(
      '/invitations/accept?x=1',
    );
  });

  it.each([
    null,
    '',
    'settings',
    'https://evil.example',
    '//evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/\\evil.example',
    '/api/v1/auth/renew',
  ])('falls back to home for %j', (value) => {
    expect(safeReturnPath(value)).toBe('/');
  });
});

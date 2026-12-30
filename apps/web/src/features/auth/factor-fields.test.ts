import { expect, it } from 'vitest';
import { normalizeCode } from './factor-fields';

it('accepts pasted codes and rejects malformed ones', () => {
  expect(normalizeCode('totp', ' 123 456 ')).toBe('123456');
  expect(normalizeCode('totp', '12345')).toBeNull();
  expect(normalizeCode('recovery', 'abcd efgh-2345 wxyz')).toBe(
    'ABCD-EFGH-2345-WXYZ',
  );
  expect(normalizeCode('recovery', 'ABCD-EFGH-2345')).toBeNull();
  expect(normalizeCode('recovery', 'ABCD-EFGH-2345-WXY1')).toBeNull();
});

import type { ApiError } from '@/lib/api/client';

const known = new Set([
  'INVALID_CREDENTIALS',
  'EMAIL_NOT_VERIFIED',
  'AUTH_RATE_LIMITED',
  'RATE_LIMITED',
  'AUTH_RATE_UNAVAILABLE',
  'CSRF_INVALID',
  'VALIDATION_ERROR',
  'INVALID_TOKEN',
  'UNAUTHORIZED',
  'INVALID_PASSWORD',
  'INVALID_MFA_CODE',
  'WEAK_PASSWORD',
  'PASSWORD_REUSED',
  'MFA_SETUP_EXPIRED',
  'MFA_SETUP_CONFLICT',
  'MFA_ALREADY_ENABLED',
  'MFA_NOT_ENABLED',
  'SLUG_TAKEN',
  'ORGANIZATION_LIMIT',
  'TEAM_MEMBER_LIMIT',
]);

export function errorMessage(
  error: unknown,
  translate: (key: string) => string,
) {
  const code = (error as ApiError | undefined)?.code;
  return translate(code && known.has(code) ? code : 'default');
}

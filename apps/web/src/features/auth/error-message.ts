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
]);

export function errorMessage(
  error: unknown,
  translate: (key: string) => string,
) {
  const code = (error as ApiError | undefined)?.code;
  return translate(code && known.has(code) ? code : 'default');
}

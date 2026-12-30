const base = 'http://return.invalid';

/** Accepts only same-origin page paths, so a link cannot redirect off-site. */
export function safeReturnPath(value: string | null | undefined): string {
  if (
    !value?.startsWith('/') ||
    value.includes('//') ||
    value.includes('\\') ||
    value.startsWith('/api/')
  )
    return '/';
  try {
    // URL parsing drops tabs and newlines, which could otherwise hide "//host".
    return new URL(value, base).origin === base ? value : '/';
  } catch {
    return '/';
  }
}

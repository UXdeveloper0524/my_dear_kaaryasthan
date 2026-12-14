import { NextResponse, type NextRequest } from 'next/server';

function safeReturnPath(value: string | null): string {
  if (
    !value ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('//') ||
    value.includes('\\')
  )
    return '/';
  return value;
}

export async function GET(request: NextRequest) {
  const navigation =
    request.headers.get('sec-fetch-mode') === 'navigate' &&
    request.headers.get('sec-fetch-dest') === 'document';
  if (
    !navigation ||
    request.headers.has('next-router-prefetch') ||
    request.headers.get('purpose') === 'prefetch'
  )
    return new NextResponse(null, {
      status: 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  const base = process.env.API_URL ?? 'http://localhost:4000';
  const headers = new Headers({ cookie: request.headers.get('cookie') ?? '' });
  for (const name of [
    'x-kaaryasthan-proxy-ip',
    'x-kaaryasthan-proxy-time',
    'x-kaaryasthan-proxy-signature',
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const csrf = await fetch(`${base}/api/v1/auth/csrf`, {
    headers,
    cache: 'no-store',
  }).catch(() => null);
  let fresh: Response | null = null;
  const csrfCookies = csrf?.headers.getSetCookie() ?? [];
  if (csrf?.ok) {
    const payload = (await csrf.json()) as { data?: { csrfToken?: string } };
    const token = payload.data?.csrfToken;
    if (token) {
      const issued = csrfCookies
        .find((cookie) => cookie.startsWith('__Secure-kaaryasthan-csrf='))
        ?.split(';')[0];
      const existing = (request.headers.get('cookie') ?? '')
        .split(';')
        .map((item) => item.trim())
        .filter((item) => !item.startsWith('__Secure-kaaryasthan-csrf='));
      if (issued) existing.push(issued);
      headers.set('cookie', existing.join('; '));
      headers.set('X-CSRF-Token', token);
      fresh = await fetch(`${base}/api/v1/auth/refresh`, {
        method: 'POST',
        headers,
        cache: 'no-store',
      }).catch(() => null);
    }
  }
  const destination = fresh?.ok
    ? safeReturnPath(request.nextUrl.searchParams.get('returnTo'))
    : '/login';
  const response = NextResponse.redirect(new URL(destination, request.url));
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  for (const cookie of [
    ...csrfCookies,
    ...(fresh?.headers.getSetCookie() ?? []),
  ])
    response.headers.append('Set-Cookie', cookie);
  return response;
}

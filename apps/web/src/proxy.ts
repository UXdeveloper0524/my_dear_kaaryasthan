import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { NextResponse, type NextRequest } from 'next/server';

const accessCookie = '__Secure-kaaryasthan-access';
const protectedPages = new Set([
  '/',
  '/settings/security',
  '/organizations/new',
]);
const tokenPages = new Set([
  '/verify-email',
  '/reset-password',
  '/invitations/accept',
]);
const authPages = new Set([
  '/login',
  '/register',
  '/forgot-password',
  ...tokenPages,
]);

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const apiPath = path.startsWith('/api/v1/');
  const requestHeaders = new Headers(request.headers);
  for (const name of [
    'x-kaaryasthan-proxy-ip',
    'x-kaaryasthan-proxy-time',
    'x-kaaryasthan-proxy-signature',
  ])
    requestHeaders.delete(name);
  const secret = process.env.WEB_PROXY_SECRET;
  if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32))
    throw new Error('WEB_PROXY_SECRET is required');
  if (secret) {
    const forwarded =
      process.env.VERCEL === '1'
        ? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        : undefined;
    const ip = forwarded && isIP(forwarded) ? forwarded : '127.0.0.1';
    const time = String(Date.now());
    requestHeaders.set('x-kaaryasthan-proxy-ip', ip);
    requestHeaders.set('x-kaaryasthan-proxy-time', time);
    requestHeaders.set(
      'x-kaaryasthan-proxy-signature',
      createHmac('sha256', secret).update(`${ip}\n${time}`).digest('hex'),
    );
  }
  if (apiPath)
    return NextResponse.next({ request: { headers: requestHeaders } });

  const nonce = randomBytes(16).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src-elem 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "connect-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  requestHeaders.set('Content-Security-Policy', policy);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-kaaryasthan-path', path);
  if (protectedPages.has(path) && !request.cookies.has(accessCookie)) {
    const url = new URL('/api/v1/auth/renew', request.url);
    url.searchParams.set('returnTo', path);
    return NextResponse.redirect(url);
  }
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  response.headers.set(
    'Referrer-Policy',
    tokenPages.has(path) ? 'no-referrer' : 'strict-origin-when-cross-origin',
  );
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Cache-Control', 'private, no-store');
  if (authPages.has(path)) response.headers.set('X-Robots-Tag', 'noindex');
  return response;
}

export const config = {
  matcher: [
    '/',
    '/login',
    '/register',
    '/verify-email',
    '/forgot-password',
    '/reset-password',
    '/invitations/accept',
    '/settings/security',
    '/organizations/new',
    '/api/v1/:path*',
  ],
};

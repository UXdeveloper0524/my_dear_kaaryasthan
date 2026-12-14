import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

const request = (
  path = '/api/v1/auth/renew?returnTo=%2F',
  extra: Record<string, string> = {},
) =>
  new NextRequest(`https://app.example.com${path}`, {
    headers: {
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
      ...extra,
    },
  });

afterEach(() => vi.unstubAllGlobals());

describe('renew navigation', () => {
  it('rejects prefetch and non-navigation without requesting a refresh', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(
      (await GET(request('/api/v1/auth/renew', { purpose: 'prefetch' })))
        .status,
    ).toBe(400);
    expect(
      (await GET(new NextRequest('https://app.example.com/api/v1/auth/renew')))
        .status,
    ).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects an unsafe return path and forwards every cookie once', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { csrfToken: 'csrf' } }), {
          headers: {
            'set-cookie': '__Secure-kaaryasthan-csrf=csrf; Secure; Path=/',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response('{}', {
          headers: [
            [
              'set-cookie',
              '__Secure-kaaryasthan-access=one; Secure; HttpOnly; Path=/',
            ],
            [
              'set-cookie',
              '__Secure-kaaryasthan-refresh=two; Secure; HttpOnly; Path=/api/v1/auth',
            ],
          ],
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const response = await GET(
      request('/api/v1/auth/renew?returnTo=%2F%2Fevil.example'),
    );
    expect(response.headers.get('location')).toBe('https://app.example.com/');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.getSetCookie()).toHaveLength(3);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

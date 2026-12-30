import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) =>
  reply(status, { data: null, meta: null, error: { code, message: code } });
const calls = (fetch: ReturnType<typeof vi.fn>, path: string) =>
  fetch.mock.calls.filter(([url]) => url === `/api/v1${path}`).length;

async function client(respond: (path: string) => Response) {
  const fetch = vi.fn(async (url: string) =>
    url === '/api/v1/auth/csrf'
      ? reply(200, { data: { csrfToken: 'csrf' } })
      : respond(url.replace('/api/v1', '')),
  );
  vi.stubGlobal('fetch', fetch);
  return { fetch, ...(await import('./client')) };
}

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe('apiRequest', () => {
  it.each(['INVALID_MFA_CODE', 'INVALID_PASSWORD', 'INVALID_CREDENTIALS'])(
    'sends a request once when it fails with %s',
    async (code) => {
      const { fetch, apiRequest } = await client(() => failure(401, code));
      await expect(
        apiRequest('/auth/2fa/challenge', z.unknown(), { method: 'POST' }),
      ).rejects.toMatchObject({ code });
      expect(calls(fetch, '/auth/2fa/challenge')).toBe(1);
      expect(calls(fetch, '/auth/refresh')).toBe(0);
    },
  );

  it('renews an ended session and repeats the request', async () => {
    let renewed = false;
    const { fetch, apiRequest } = await client((path) => {
      if (path === '/auth/refresh') {
        renewed = true;
        return reply(200, {});
      }
      return renewed ? reply(200, { ok: true }) : failure(401, 'UNAUTHORIZED');
    });
    await expect(
      apiRequest('/auth/me', z.object({ ok: z.boolean() })),
    ).resolves.toEqual({ ok: true });
    expect(calls(fetch, '/auth/refresh')).toBe(1);
  });

  it('reports an ended session that cannot be renewed', async () => {
    const { apiRequest } = await client(() => failure(401, 'UNAUTHORIZED'));
    await expect(apiRequest('/auth/me', z.unknown())).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });
});

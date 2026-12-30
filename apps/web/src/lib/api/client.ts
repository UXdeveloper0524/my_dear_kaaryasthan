'use client';

import { z } from 'zod';

const errorEnvelope = z.object({
  error: z.object({ code: z.string() }).nullable(),
});
export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public requestId: string | null,
  ) {
    super(code);
  }
}

const sessionChangingPaths = new Set([
  '/auth/login',
  '/auth/logout',
  '/auth/refresh',
  '/auth/reset-password',
  '/auth/2fa/challenge',
]);

let csrfToken: string | undefined;
let csrfPending: Promise<string> | undefined;
let refreshPending: Promise<boolean> | undefined;
const channel =
  typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('kaaryasthan-auth')
    : null;
channel?.addEventListener('message', (event) => {
  if (event.data === 'logout') {
    csrfToken = undefined;
    window.location.assign('/login');
  }
});

export function clearCsrf() {
  csrfToken = undefined;
  csrfPending = undefined;
}

async function csrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  csrfPending ??= fetch('/api/v1/auth/csrf', {
    credentials: 'include',
    cache: 'no-store',
  })
    .then(async (response) => {
      if (!response.ok)
        throw new ApiError(
          'AUTH_RATE_UNAVAILABLE',
          response.status,
          response.headers.get('x-request-id'),
        );
      const parsed = z
        .object({ data: z.object({ csrfToken: z.string() }) })
        .parse(await response.json());
      return (csrfToken = parsed.data.csrfToken);
    })
    .finally(() => {
      csrfPending = undefined;
    });
  return csrfPending;
}

async function send(path: string, init: RequestInit, mutation: boolean) {
  const headers = new Headers(init.headers);
  if (mutation) {
    headers.set('Content-Type', 'application/json');
    headers.set('X-CSRF-Token', await csrf());
  }
  return fetch(`/api/v1${path}`, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });
}

async function decoded<T>(
  response: Response,
  schema: z.ZodType<T>,
): Promise<T> {
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code =
      errorEnvelope.safeParse(json).data?.error?.code ?? 'UNKNOWN_ERROR';
    throw new ApiError(
      code,
      response.status,
      response.headers.get('x-request-id'),
    );
  }
  return schema.parse(json);
}

async function renew(): Promise<boolean> {
  const perform = async () => {
    clearCsrf();
    const response = await send('/auth/refresh', { method: 'POST' }, true);
    if (response.status === 409) {
      const code = errorEnvelope.safeParse(await response.clone().json()).data
        ?.error?.code;
      if (code === 'REFRESH_RETRY') {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return true;
      }
    }
    clearCsrf();
    return response.ok;
  };
  refreshPending ??= perform().finally(() => {
    refreshPending = undefined;
  });
  return refreshPending;
}

async function sessionEnded(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  const json: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return errorEnvelope.safeParse(json).data?.error?.code === 'UNAUTHORIZED';
}

async function recover(
  path: string,
  init: RequestInit,
  mutation: boolean,
): Promise<Response> {
  const underLock = async () => {
    const retry = await send(path, init, mutation);
    if (!(await sessionEnded(retry))) return retry;
    if (!(await renew())) return retry;
    return send(path, init, mutation);
  };
  return navigator.locks
    ? navigator.locks.request('kaaryasthan-refresh', underLock)
    : underLock();
}

export async function apiRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
  { announceLogout = true }: { announceLogout?: boolean } = {},
): Promise<T> {
  const mutation = !!init.method && init.method !== 'GET';
  let response = await send(path, init, mutation);
  if (response.status === 403 && mutation) {
    const code = errorEnvelope.safeParse(await response.clone().json()).data
      ?.error?.code;
    if (code === 'CSRF_INVALID') {
      clearCsrf();
      response = await send(path, init, mutation);
    }
  }
  // Wrong passwords and security codes are also 401. Retrying those would spend
  // limited attempts, so only an ended session is renewed.
  if (await sessionEnded(response)) {
    response = await recover(path, init, mutation);
    if (await sessionEnded(response)) {
      if (announceLogout) channel?.postMessage('logout');
      throw new ApiError(
        'UNAUTHORIZED',
        401,
        response.headers.get('x-request-id'),
      );
    }
  }
  const value = await decoded(response, schema);
  if (sessionChangingPaths.has(path)) clearCsrf();
  if (path === '/auth/logout') channel?.postMessage('logout');
  return value;
}

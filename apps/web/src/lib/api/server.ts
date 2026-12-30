import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { z } from 'zod';
import { meResponseSchema } from '@kaaryasthan/shared/auth';
import { organizationListResponseSchema } from '@kaaryasthan/shared/tenant';
import { collectOrganizations } from '@/lib/api/organizations';
import { safeReturnPath } from '@/lib/return-path';

async function serverRequest<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const incoming = await headers();
  const forwarded = new Headers({ cookie: (await cookies()).toString() });
  for (const name of [
    'x-kaaryasthan-proxy-ip',
    'x-kaaryasthan-proxy-time',
    'x-kaaryasthan-proxy-signature',
  ]) {
    const value = incoming.get(name);
    if (value) forwarded.set(name, value);
  }
  const response = await fetch(
    `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1${path}`,
    {
      headers: forwarded,
      cache: 'no-store',
      redirect: 'manual',
    },
  );
  if (response.status === 401) {
    const returnTo = safeReturnPath(incoming.get('x-kaaryasthan-path'));
    redirect(`/api/v1/auth/renew?returnTo=${encodeURIComponent(returnTo)}`);
  }
  if (!response.ok) throw new Error('API request unavailable');
  return schema.parse(await response.json());
}

export const getSession = cache(
  async () => (await serverRequest('/auth/me', meResponseSchema)).data,
);

export const getOrganizations = cache(() =>
  collectOrganizations((path) =>
    serverRequest(path, organizationListResponseSchema),
  ),
);

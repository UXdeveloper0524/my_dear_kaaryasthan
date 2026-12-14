import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { meResponseSchema } from '@kaaryasthan/shared';

export const getSession = cache(async () => {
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
    `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1/auth/me`,
    {
      headers: forwarded,
      cache: 'no-store',
      redirect: 'manual',
    },
  );
  if (response.status === 401) redirect('/api/v1/auth/renew?returnTo=/');
  if (!response.ok) throw new Error('Session lookup unavailable');
  return meResponseSchema.parse(await response.json()).data;
});

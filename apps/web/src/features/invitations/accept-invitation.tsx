'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  logoutResponseSchema,
  meResponseSchema,
} from '@kaaryasthan/shared/auth';
import { acceptedInvitationResponseSchema } from '@kaaryasthan/shared/tenant';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/features/auth/error-message';
import {
  listOrganizations,
  openOrganization,
} from '@/features/organizations/api';
import { apiRequest } from '@/lib/api/client';
import type { Organization } from '@/lib/api/organizations';
import { useFragmentToken } from '@/lib/use-fragment-token';

type Account =
  | { state: 'checking' }
  | { state: 'signed-out' }
  | { state: 'failed' }
  | { state: 'signed-in'; email: string };

export function AcceptInvitation() {
  const t = useTranslations('invitation');
  const auth = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const token = useFragmentToken();
  const [account, setAccount] = useState<Account>({ state: 'checking' });
  const [joined, setJoined] = useState<Organization | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!token) return;
    apiRequest('/auth/me', meResponseSchema, {}, { announceLogout: false })
      .then(({ data }) =>
        setAccount({ state: 'signed-in', email: data.user.email }),
      )
      .catch((error: { code?: string }) =>
        setAccount({
          state: error.code === 'UNAUTHORIZED' ? 'signed-out' : 'failed',
        }),
      );
  }, [token]);

  function signIn() {
    // The token stays in the fragment, which browsers never send to a server.
    window.location.assign(
      `/login?returnTo=${encodeURIComponent('/invitations/accept')}#token=${encodeURIComponent(token ?? '')}`,
    );
  }

  async function run(work: () => Promise<void>) {
    setIssue('');
    setPending(true);
    try {
      await work();
    } catch (error) {
      if ((error as { code?: string }).code === 'UNAUTHORIZED')
        setAccount({ state: 'signed-out' });
      else setIssue(errorMessage(error, errors));
    } finally {
      setPending(false);
    }
  }

  async function accept() {
    const before = new Set((await listOrganizations()).map(({ id }) => id));
    await apiRequest('/invitations/accept', acceptedInvitationResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    // The API answers the same way for any token, so membership is the proof.
    const added = (await listOrganizations()).find(({ id }) => !before.has(id));
    if (added) setJoined(added);
    else setUnconfirmed(true);
  }

  async function switchAccount() {
    await apiRequest('/auth/logout', logoutResponseSchema, { method: 'POST' });
    signIn();
  }

  let content: React.ReactNode;
  if (token === null) content = <p role="alert">{t('missing')}</p>;
  else if (joined)
    content = (
      <>
        <p role="status">{t('joined', { name: joined.name })}</p>
        <Button
          disabled={pending}
          onClick={() => run(() => openOrganization(joined.id))}
        >
          {t('open', { name: joined.name })}
        </Button>
      </>
    );
  else if (account.state === 'checking' || token === undefined)
    content = <p role="status">{common('loading')}</p>;
  else if (account.state === 'failed')
    content = <p role="alert">{errors('default')}</p>;
  else if (account.state === 'signed-out')
    content = (
      <>
        <p>{t('signInText')}</p>
        <Button onClick={signIn}>{auth('loginAction')}</Button>
        <p>{t('registerText')}</p>
        <Link href="/register">{auth('registerLink')}</Link>
      </>
    );
  else
    content = (
      <>
        <p>{t('signedInAs', { email: account.email })}</p>
        {unconfirmed ? (
          <p role="alert">{t('unconfirmed')}</p>
        ) : (
          <Button disabled={pending} onClick={() => run(accept)}>
            {pending ? common('loading') : t('accept')}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => run(switchAccount)}
        >
          {t('switchAccount')}
        </Button>
        {unconfirmed && <Link href="/">{common('home')}</Link>}
      </>
    );

  return (
    <section className="auth-card" aria-labelledby="invitation-title">
      <h1 id="invitation-title">{t('title')}</h1>
      {content}
      {issue && (
        <p className="field-error" role="alert">
          {issue}
        </p>
      )}
    </section>
  );
}

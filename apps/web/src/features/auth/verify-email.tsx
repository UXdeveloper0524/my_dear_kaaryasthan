'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  verifyEmailSchema,
  verifiedResponseSchema,
} from '@kaaryasthan/shared/auth';
import { apiRequest } from '@/lib/api/client';
import { errorMessage } from './error-message';

export function VerifyEmail() {
  const t = useTranslations('auth');
  const errors = useTranslations('errors');
  const started = useRef(false);
  const [status, setStatus] = useState<
    'working' | 'done' | 'missing' | 'failed'
  >('working');
  const [issue, setIssue] = useState('');
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      'token',
    );
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search,
    );
    if (!token || !verifyEmailSchema.safeParse({ token }).success) {
      setStatus('missing');
      return;
    }
    apiRequest('/auth/verify-email', verifiedResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
      .then(() => setStatus('done'))
      .catch((error) => {
        setIssue(errorMessage(error, errors));
        setStatus('failed');
      });
  }, [errors]);
  return (
    <section className="auth-card" aria-labelledby="verify-title">
      <h1 id="verify-title">{t('verifyTitle')}</h1>
      <p role="status">
        {status === 'working'
          ? t('verifyAction')
          : status === 'done'
            ? t('verifyDone')
            : status === 'missing'
              ? t('verifyMissing')
              : issue}
      </p>
      <Link href="/login">{t('loginLink')}</Link>
    </section>
  );
}

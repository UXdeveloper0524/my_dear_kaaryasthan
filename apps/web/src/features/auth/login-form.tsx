'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  loginSchema,
  loginResponseSchema,
  acceptedResponseSchema,
} from '@kaaryasthan/shared/auth';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { safeReturnPath } from '@/lib/return-path';
import { useFragmentToken } from '@/lib/use-fragment-token';
import { errorMessage } from './error-message';
import { MfaChallenge } from './mfa-challenge';

type Values = z.infer<typeof loginSchema>;
export function LoginForm() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [issue, setIssue] = useState('');
  const [unverified, setUnverified] = useState(false);
  const [resending, setResending] = useState(false);
  const [challengeToken, setChallengeToken] = useState('');
  const invitationToken = useFragmentToken();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors: fields, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(loginSchema) });
  function finish() {
    const target = safeReturnPath(
      new URLSearchParams(window.location.search).get('returnTo'),
    );
    window.location.assign(
      target === '/invitations/accept' && invitationToken
        ? `${target}#token=${encodeURIComponent(invitationToken)}`
        : target,
    );
  }
  async function submit(values: Values) {
    setIssue('');
    setUnverified(false);
    try {
      const result = await apiRequest('/auth/login', loginResponseSchema, {
        method: 'POST',
        body: JSON.stringify(values),
      });
      if ('mfaRequired' in result.data) {
        setChallengeToken(result.data.challengeToken);
        return;
      }
      finish();
    } catch (error) {
      if ((error as { code?: string }).code === 'EMAIL_NOT_VERIFIED')
        setUnverified(true);
      setIssue(errorMessage(error, errors));
    }
  }
  async function resend() {
    setResending(true);
    try {
      await apiRequest('/auth/verify-email/resend', acceptedResponseSchema, {
        method: 'POST',
        body: JSON.stringify({ email: watch('email') }),
      });
      setIssue(t('resendDone'));
    } catch (error) {
      setIssue(errorMessage(error, errors));
    } finally {
      setResending(false);
    }
  }
  if (challengeToken)
    return (
      <MfaChallenge
        challengeToken={challengeToken}
        onSuccess={finish}
        onRestart={(message) => {
          setChallengeToken('');
          setValue('password', '');
          setIssue(message);
        }}
      />
    );
  return (
    <section className="auth-card" aria-labelledby="login-title">
      <h1 id="login-title">{t('loginTitle')}</h1>
      <form onSubmit={handleSubmit(submit)} noValidate>
        <label htmlFor="login-email">{common('email')}</label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          {...register('email')}
          aria-invalid={!!fields.email}
        />
        {fields.email && (
          <p className="field-error" role="alert">
            {errors('VALIDATION_ERROR')}
          </p>
        )}
        <label htmlFor="login-password">{common('password')}</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          {...register('password')}
          aria-invalid={!!fields.password}
        />
        {fields.password && (
          <p className="field-error" role="alert">
            {errors('VALIDATION_ERROR')}
          </p>
        )}
        {issue && (
          <p className={unverified ? '' : 'field-error'} role="alert">
            {issue}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? common('loading') : t('loginAction')}
        </Button>
      </form>
      {unverified && (
        <Button variant="outline" onClick={resend} disabled={resending}>
          {t('resend')}
        </Button>
      )}
      <Link href="/forgot-password">{t('forgotLink')}</Link>
      <Link href="/register">{t('registerLink')}</Link>
    </section>
  );
}

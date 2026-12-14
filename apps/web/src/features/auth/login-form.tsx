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
} from '@kaaryasthan/shared';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { errorMessage } from './error-message';

type Values = z.infer<typeof loginSchema>;
export function LoginForm() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [issue, setIssue] = useState('');
  const [unverified, setUnverified] = useState(false);
  const [resending, setResending] = useState(false);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors: fields, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(loginSchema) });
  async function submit(values: Values) {
    setIssue('');
    setUnverified(false);
    try {
      const result = await apiRequest('/auth/login', loginResponseSchema, {
        method: 'POST',
        body: JSON.stringify(values),
      });
      if ('mfaRequired' in result.data) {
        setIssue(t('mfaPending'));
        return;
      }
      window.location.assign('/');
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
      <Link href="/register">{t('registerLink')}</Link>
    </section>
  );
}

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  acceptedResponseSchema,
  forgotPasswordSchema,
} from '@kaaryasthan/shared/auth';
import type { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { errorMessage } from './error-message';

type Values = z.infer<typeof forgotPasswordSchema>;

export function ForgotPassword() {
  const t = useTranslations('recovery');
  const auth = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [done, setDone] = useState(false);
  const [issue, setIssue] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors: fields, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(forgotPasswordSchema) });

  async function submit(values: Values) {
    setIssue('');
    try {
      await apiRequest('/auth/forgot-password', acceptedResponseSchema, {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setDone(true);
    } catch (error) {
      setIssue(errorMessage(error, errors));
    }
  }

  return (
    <section className="auth-card" aria-labelledby="forgot-title">
      <h1 id="forgot-title">{t('forgotTitle')}</h1>
      {done ? (
        <p role="status">{t('forgotDone')}</p>
      ) : (
        <>
          <p>{t('forgotText')}</p>
          <form onSubmit={handleSubmit(submit)} noValidate>
            <FormField
              label={common('email')}
              type="email"
              autoComplete="email"
              error={fields.email && errors('EMAIL_FORMAT')}
              {...register('email')}
            />
            {issue && (
              <p className="field-error" role="alert">
                {issue}
              </p>
            )}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? common('loading') : t('forgotAction')}
            </Button>
          </form>
        </>
      )}
      <Link href="/login">{auth('backToLogin')}</Link>
    </section>
  );
}

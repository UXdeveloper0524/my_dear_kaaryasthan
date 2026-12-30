'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  registerSchema,
  acceptedResponseSchema,
} from '@kaaryasthan/shared/auth';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { errorMessage } from './error-message';

type Values = z.infer<typeof registerSchema>;
export function RegisterForm() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [done, setDone] = useState(false);
  const [issue, setIssue] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors: fields, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(registerSchema) });
  async function submit(values: Values) {
    setIssue('');
    try {
      await apiRequest('/auth/register', acceptedResponseSchema, {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setDone(true);
    } catch (error) {
      setIssue(errorMessage(error, errors));
    }
  }
  return (
    <section className="auth-card" aria-labelledby="register-title">
      <h1 id="register-title">{t('registerTitle')}</h1>
      {done ? (
        <p role="status">{t('registerDone')}</p>
      ) : (
        <form onSubmit={handleSubmit(submit)} noValidate>
          <label htmlFor="register-name">{common('name')}</label>
          <input
            id="register-name"
            autoComplete="name"
            {...register('displayName')}
            aria-invalid={!!fields.displayName}
          />
          {fields.displayName && (
            <p className="field-error" role="alert">
              {errors('VALIDATION_ERROR')}
            </p>
          )}
          <label htmlFor="register-email">{common('email')}</label>
          <input
            id="register-email"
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
          <label htmlFor="register-password">{common('password')}</label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            {...register('password')}
            aria-invalid={!!fields.password}
          />
          {fields.password && (
            <p className="field-error" role="alert">
              {errors('VALIDATION_ERROR')}
            </p>
          )}
          {issue && (
            <p className="field-error" role="alert">
              {issue}
            </p>
          )}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? common('loading') : t('registerAction')}
          </Button>
        </form>
      )}
      <Link href="/login">{t('loginLink')}</Link>
    </section>
  );
}

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  passwordSchema,
  resetPasswordResponseSchema,
  resetPasswordSchema,
} from '@kaaryasthan/shared/auth';
import { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { useFragmentToken } from '@/lib/use-fragment-token';
import { errorMessage } from './error-message';

const formSchema = z
  .object({ newPassword: passwordSchema, confirmation: z.string() })
  .refine((value) => value.newPassword === value.confirmation, {
    path: ['confirmation'],
  });
type Values = z.infer<typeof formSchema>;

export function ResetPassword() {
  const t = useTranslations('recovery');
  const auth = useTranslations('auth');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const token = useFragmentToken();
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [issue, setIssue] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors: fields, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(formSchema) });

  async function submit({ newPassword }: Values) {
    setIssue('');
    try {
      await apiRequest('/auth/reset-password', resetPasswordResponseSchema, {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      setDone(true);
    } catch (error) {
      if ((error as { code?: string }).code === 'INVALID_TOKEN')
        setExpired(true);
      else setIssue(errorMessage(error, errors));
    }
  }

  const unusable =
    expired ||
    token === null ||
    (token !== undefined &&
      !resetPasswordSchema.shape.token.safeParse(token).success);

  return (
    <section className="auth-card" aria-labelledby="reset-title">
      <h1 id="reset-title">{t('resetTitle')}</h1>
      {done ? (
        <p role="status">{t('resetDone')}</p>
      ) : unusable ? (
        <>
          <p role="alert">{errors('INVALID_TOKEN')}</p>
          <Link href="/forgot-password">{t('requestAnother')}</Link>
        </>
      ) : (
        <form onSubmit={handleSubmit(submit)} noValidate>
          <FormField
            label={t('newPassword')}
            type="password"
            autoComplete="new-password"
            hint={t('passwordHint')}
            error={fields.newPassword && t('passwordLength')}
            {...register('newPassword')}
          />
          <FormField
            label={t('confirmPassword')}
            type="password"
            autoComplete="new-password"
            error={fields.confirmation && t('passwordMismatch')}
            {...register('confirmation')}
          />
          {issue && (
            <p className="field-error" role="alert">
              {issue}
            </p>
          )}
          <Button type="submit" disabled={isSubmitting || !token}>
            {isSubmitting ? common('loading') : t('resetAction')}
          </Button>
        </form>
      )}
      <Link href="/login">{auth('backToLogin')}</Link>
    </section>
  );
}

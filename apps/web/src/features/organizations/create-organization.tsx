'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createOrganizationSchema } from '@kaaryasthan/shared/tenant';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/features/auth/error-message';
import { createOrganization, openOrganization } from './api';
import { slugFromName } from './slug';

const formSchema = createOrganizationSchema.pick({ name: true, slug: true });
type Values = { name: string; slug: string };

export function CreateOrganization() {
  const t = useTranslations('organization');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [issue, setIssue] = useState('');
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors: fields, dirtyFields, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', slug: '' },
  });

  async function submit(values: Values) {
    setIssue('');
    let id: string;
    try {
      id = (await createOrganization(values)).id;
    } catch (error) {
      if ((error as { code?: string }).code === 'SLUG_TAKEN')
        setError('slug', { type: 'taken' }, { shouldFocus: true });
      else setIssue(errorMessage(error, errors));
      return;
    }
    try {
      await openOrganization(id);
    } catch {
      // It exists now, so resubmitting would fail. Home lists it to open.
      window.location.assign('/');
    }
  }

  return (
    <section className="auth-card" aria-labelledby="organization-title">
      <h1 id="organization-title">{t('createTitle')}</h1>
      <form onSubmit={handleSubmit(submit)} noValidate>
        <FormField
          label={t('name')}
          autoComplete="organization"
          error={fields.name && t('nameError')}
          {...register('name', {
            onChange: (event: { target: { value: string } }) => {
              if (!dirtyFields.slug)
                setValue('slug', slugFromName(event.target.value));
            },
          })}
        />
        <FormField
          label={t('slug')}
          hint={t('slugHint')}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={
            fields.slug &&
            (fields.slug.type === 'taken'
              ? errors('SLUG_TAKEN')
              : t('slugError'))
          }
          {...register('slug')}
        />
        {issue && (
          <p className="field-error" role="alert">
            {issue}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? common('loading') : t('createAction')}
        </Button>
      </form>
    </section>
  );
}

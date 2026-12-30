'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/features/auth/error-message';
import type { Organization } from '@/lib/api/organizations';
import { openOrganization } from './api';

export function ChooseOrganization({
  organizations,
}: {
  organizations: Organization[];
}) {
  const t = useTranslations('organization');
  const errors = useTranslations('errors');
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState('');
  return (
    <section className="auth-card" aria-labelledby="choose-title">
      <h2 id="choose-title">
        {organizations.length ? t('chooseTitle') : t('emptyTitle')}
      </h2>
      <p>{organizations.length ? t('chooseText') : t('emptyText')}</p>
      {organizations.length > 0 && (
        <ul className="choice-list">
          {organizations.map((organization) => (
            <li key={organization.id}>
              <Button
                variant="outline"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  setIssue('');
                  try {
                    await openOrganization(organization.id);
                  } catch (error) {
                    setIssue(errorMessage(error, errors));
                    setPending(false);
                  }
                }}
              >
                {t('open', { name: organization.name })}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {issue && (
        <p className="field-error" role="alert">
          {issue}
        </p>
      )}
      <Button asChild variant={organizations.length ? 'outline' : 'default'}>
        <Link href="/organizations/new">{t('createAction')}</Link>
      </Button>
    </section>
  );
}

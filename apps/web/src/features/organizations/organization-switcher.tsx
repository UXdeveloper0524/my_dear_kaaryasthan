'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ChevronsUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { errorMessage } from '@/features/auth/error-message';
import type { Organization } from '@/lib/api/organizations';
import { openOrganization } from './api';

export function OrganizationSwitcher({
  organizations,
  activeOrganizationId,
}: {
  organizations: Organization[];
  activeOrganizationId: string | null;
}) {
  const t = useTranslations('organization');
  const errors = useTranslations('errors');
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState('');
  const active = organizations.find((item) => item.id === activeOrganizationId);
  const current = active?.name ?? t('none');

  async function change(id: string) {
    if (id === activeOrganizationId) return;
    setPending(true);
    setIssue('');
    try {
      await openOrganization(id);
    } catch (error) {
      setIssue(errorMessage(error, errors));
      setPending(false);
    }
  }

  return (
    <div className="org-switcher">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            disabled={pending}
            aria-label={t('switcher', { name: current })}
          >
            <span className="org-name">{current}</span>
            <ChevronsUpDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {organizations.length > 0 && (
            <>
              <DropdownMenuRadioGroup
                value={activeOrganizationId ?? ''}
                onValueChange={change}
              >
                {organizations.map((organization) => (
                  <DropdownMenuRadioItem
                    key={organization.id}
                    value={organization.id}
                  >
                    {organization.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem asChild>
            <Link href="/organizations/new">{t('createAction')}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {issue && (
        <p className="field-error" role="alert">
          {issue}
        </p>
      )}
    </div>
  );
}

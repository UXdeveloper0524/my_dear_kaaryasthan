'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { logoutResponseSchema } from '@kaaryasthan/shared/auth';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';

export function LogoutButton() {
  const t = useTranslations('common');
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await apiRequest('/auth/logout', logoutResponseSchema, {
            method: 'POST',
          });
        } finally {
          window.location.assign('/login');
        }
      }}
    >
      {pending ? t('loading') : t('logout')}
    </Button>
  );
}

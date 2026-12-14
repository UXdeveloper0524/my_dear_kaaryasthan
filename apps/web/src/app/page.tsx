import { getTranslations } from 'next-intl/server';
import { AppShell } from '@/components/app-shell';
import { getSession } from '@/lib/api/server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await getSession();
  const t = await getTranslations('auth');
  return (
    <AppShell name={session.user.displayName}>
      <h1>{t('homeTitle')}</h1>
      <p>{t('homeText')}</p>
    </AppShell>
  );
}

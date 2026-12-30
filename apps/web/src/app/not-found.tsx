import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
export default async function NotFound() {
  const t = await getTranslations('boundaries');
  const c = await getTranslations('common');
  return (
    <main className="boundary">
      <h1>{t('notFound')}</h1>
      <Link href="/">{c('home')}</Link>
    </main>
  );
}

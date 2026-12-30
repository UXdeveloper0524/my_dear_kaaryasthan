import { getTranslations } from 'next-intl/server';
export default async function Loading() {
  const t = await getTranslations('boundaries');
  return (
    <main className="boundary" role="status">
      {t('loading')}
    </main>
  );
}

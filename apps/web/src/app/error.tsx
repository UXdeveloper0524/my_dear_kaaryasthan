'use client';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
export default function ErrorBoundary({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const t = useTranslations('boundaries');
  const common = useTranslations('common');
  return (
    <main className="boundary">
      <h1>{t('error')}</h1>
      <Button onClick={reset}>{common('retry')}</Button>
    </main>
  );
}

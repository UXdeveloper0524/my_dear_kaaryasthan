'use client';
import { useTranslations } from 'next-intl';
// Loaded with every page, so it avoids the shared Button and its dependencies.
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
      <button type="button" onClick={reset}>
        {common('retry')}
      </button>
    </main>
  );
}

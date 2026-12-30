import { getTranslations } from 'next-intl/server';
import { BrandLogo } from '@/components/brand-logo';

export const dynamic = 'force-dynamic';
export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = await getTranslations('brand');
  return (
    <main className="auth-layout">
      <div className="auth-brand">
        <BrandLogo alt={t('name')} width={300} height={60} />
        <p>{t('descriptor')}</p>
      </div>
      {children}
    </main>
  );
}

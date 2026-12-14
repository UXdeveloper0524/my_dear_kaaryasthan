import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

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
        <Image
          src="/brand/kaaryasthan-logo-horizontal-colour.svg"
          alt={t('name')}
          width={300}
          height={60}
          priority
        />
        <p>{t('descriptor')}</p>
      </div>
      {children}
    </main>
  );
}

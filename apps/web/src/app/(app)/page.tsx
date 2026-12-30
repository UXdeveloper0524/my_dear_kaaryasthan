import { getTranslations } from 'next-intl/server';
import { ChooseOrganization } from '@/features/organizations/choose-organization';
import { getOrganizations, getSession } from '@/lib/api/server';

export default async function HomePage() {
  const { session } = await getSession();
  const organizations = await getOrganizations();
  const active = organizations.find(
    (organization) => organization.id === session.activeOrganizationId,
  );
  const t = await getTranslations('auth');
  return (
    <>
      <h1>{t('homeTitle')}</h1>
      {active ? (
        <>
          <p>
            <strong>{active.name}</strong>
          </p>
          <p>{t('homeText')}</p>
        </>
      ) : (
        <ChooseOrganization organizations={organizations} />
      )}
    </>
  );
}

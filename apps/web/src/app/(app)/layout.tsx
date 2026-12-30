import { AppShell } from '@/components/app-shell';
import { getOrganizations, getSession } from '@/lib/api/server';

export const dynamic = 'force-dynamic';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, session } = await getSession();
  return (
    <AppShell
      name={user.displayName}
      organizations={await getOrganizations()}
      activeOrganizationId={session.activeOrganizationId}
    >
      {children}
    </AppShell>
  );
}

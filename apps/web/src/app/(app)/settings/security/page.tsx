import { SecuritySettings } from '@/features/security/security-settings';
import { getSession } from '@/lib/api/server';

export default async function Page() {
  const { user } = await getSession();
  return <SecuritySettings initialEnabled={user.mfaEnabled} />;
}

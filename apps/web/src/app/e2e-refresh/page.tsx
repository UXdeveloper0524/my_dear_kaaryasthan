import { notFound } from 'next/navigation';
import { RefreshProbe } from './refresh-probe';

export default function E2eRefreshPage() {
  if (process.env.NODE_ENV !== 'development' || process.env.E2E_TEST !== 'true')
    notFound();
  return <RefreshProbe />;
}

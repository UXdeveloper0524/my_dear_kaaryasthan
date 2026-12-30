import type { z } from 'zod';
import type {
  organizationListResponseSchema,
  organizationSchema,
} from '@kaaryasthan/shared/tenant';

export type Organization = z.infer<typeof organizationSchema>;
type Page = z.infer<typeof organizationListResponseSchema>;

const maxPages = 10;

/** Follows cursors so members of many organizations see all of them. */
export async function collectOrganizations(
  fetchPage: (path: string) => Promise<Page>,
): Promise<Organization[]> {
  const items: Organization[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const query = new URLSearchParams({ limit: '100' });
    if (cursor) query.set('cursor', cursor);
    const { data }: Page = await fetchPage(`/organizations?${query}`);
    items.push(...data.items);
    cursor = data.nextCursor;
    if (!cursor) return items;
  }
  throw new Error('Too many organizations to list');
}

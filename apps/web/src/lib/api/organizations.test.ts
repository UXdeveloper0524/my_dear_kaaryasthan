import { expect, it, vi } from 'vitest';
import { collectOrganizations } from './organizations';

const organization = (id: string) => ({
  id,
  name: id,
  slug: id,
  branding: { logoUrl: null, primaryColor: null },
});
const page = (ids: string[], nextCursor: string | null) => ({
  data: { items: ids.map(organization), nextCursor },
  meta: null,
  error: null,
});

it('follows cursors until every organization is loaded', async () => {
  const fetchPage = vi
    .fn()
    .mockResolvedValueOnce(page(['a'], 'next'))
    .mockResolvedValueOnce(page(['b'], null));
  const result = await collectOrganizations(fetchPage);
  expect(result.map(({ id }) => id)).toEqual(['a', 'b']);
  expect(fetchPage).toHaveBeenLastCalledWith(
    '/organizations?limit=100&cursor=next',
  );
});

it('fails instead of silently hiding organizations', async () => {
  await expect(
    collectOrganizations(async () => page(['a'], 'next')),
  ).rejects.toThrow('Too many organizations');
});

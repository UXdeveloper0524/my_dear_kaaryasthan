import {
  createOrganizationResponseSchema,
  organizationListResponseSchema,
  switchOrganizationResponseSchema,
  type createOrganizationSchema,
} from '@kaaryasthan/shared/tenant';
import type { z } from 'zod';
import { apiRequest } from '@/lib/api/client';
import { collectOrganizations } from '@/lib/api/organizations';

export function listOrganizations() {
  return collectOrganizations((path) =>
    apiRequest(path, organizationListResponseSchema),
  );
}

export async function createOrganization(
  values: z.infer<typeof createOrganizationSchema>,
) {
  const result = await apiRequest(
    '/organizations',
    createOrganizationResponseSchema,
    { method: 'POST', body: JSON.stringify(values) },
  );
  return result.data.organization;
}

/** Changes the active organization, then reloads so no old data stays on screen. */
export async function openOrganization(organizationId: string) {
  await apiRequest('/organizations/switch', switchOrganizationResponseSchema, {
    method: 'POST',
    body: JSON.stringify({ organizationId }),
  });
  window.location.assign('/');
}

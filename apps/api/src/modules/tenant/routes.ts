import { Router } from 'express';
import {
  createOrganizationSchema,
  updateOrganizationSchema,
  switchOrganizationSchema,
  createRoleSchema,
  updateRoleSchema,
  roleIdSchema,
  cursorQuerySchema,
  memberIdSchema,
  invitationIdSchema,
  transferIdSchema,
  createInvitationSchema,
  acceptInvitationSchema,
  changeMemberRoleSchema,
  createOwnershipTransferSchema,
  confirmOwnershipTransferSchema,
  emptyMutationSchema,
  emptyQuerySchema,
} from '@kaaryasthan/shared';
import { requireAuth } from '../../middleware/auth-session.js';
import { requireCsrf } from '../../middleware/auth-csrf.js';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../../middleware/validate.js';
import * as controller from './controller.js';
import * as people from './people-controller.js';
import {
  registerRoute,
  type RoutePolicy,
} from '../../middleware/route-policy.js';

export const tenantRoutePermissions = {
  'POST /organizations': 'verified-user',
  'GET /organizations': 'active-memberships',
  'GET /organizations/current': 'organization.view',
  'PATCH /organizations/current': 'organization.manage',
  'POST /organizations/switch': 'active-membership',
  'GET /roles': 'roles.view',
  'POST /roles': 'roles.manage',
  'GET /roles/:roleId': 'roles.view',
  'PATCH /roles/:roleId': 'roles.manage',
  'DELETE /roles/:roleId': 'roles.manage',
  'GET /memberships': 'members.directory',
  'GET /memberships/:memberId': 'members.directory',
  'PATCH /memberships/:memberId/role': 'members.invite_and_deactivate',
  'POST /memberships/:memberId/deactivate': 'members.invite_and_deactivate',
  'POST /memberships/:memberId/reactivate': 'members.invite_and_deactivate',
  'POST /memberships/me/leave': 'organization.view',
  'GET /invitations': 'members.invite_and_deactivate',
  'POST /invitations': 'members.invite_and_deactivate',
  'POST /invitations/:invitationId/resend': 'members.invite_and_deactivate',
  'POST /invitations/:invitationId/revoke': 'members.invite_and_deactivate',
  'POST /invitations/accept': 'verified-user',
  'POST /ownership-transfers': 'organization.manage',
  'POST /ownership-transfers/:transferId/accept': 'organization.view',
  'POST /ownership-transfers/:transferId/cancel': 'organization.manage',
  'POST /ownership-transfers/:transferId/decline': 'organization.view',
} as const;
const accountPolicy = { kind: 'account' } as const;
function tenantPolicy(
  permission: Extract<RoutePolicy, { kind: 'tenant' }>['permission'],
): RoutePolicy {
  return { kind: 'tenant', permission };
}

export const tenantRoutes = Router();
tenantRoutes.use((request, _response, next) =>
  [
    'organizations',
    'roles',
    'memberships',
    'invitations',
    'ownership-transfers',
  ].includes(request.path.split('/')[1] ?? '')
    ? next()
    : next('router'),
);
tenantRoutes.use(requireAuth);
registerRoute(
  tenantRoutes,
  'post',
  '/organizations',
  accountPolicy,
  requireCsrf,
  validateBody(createOrganizationSchema),
  controller.createOrganization,
);
registerRoute(
  tenantRoutes,
  'get',
  '/organizations',
  accountPolicy,
  validateQuery(cursorQuerySchema),
  controller.listOrganizations,
);
registerRoute(
  tenantRoutes,
  'get',
  '/organizations/current',
  tenantPolicy(tenantRoutePermissions['GET /organizations/current']),
  controller.currentOrganization,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/organizations/current',
  tenantPolicy(tenantRoutePermissions['PATCH /organizations/current']),
  requireCsrf,
  validateBody(updateOrganizationSchema),
  controller.updateOrganization,
);
registerRoute(
  tenantRoutes,
  'post',
  '/organizations/switch',
  accountPolicy,
  requireCsrf,
  validateBody(switchOrganizationSchema),
  controller.switchOrganization,
);
registerRoute(
  tenantRoutes,
  'get',
  '/roles',
  tenantPolicy(tenantRoutePermissions['GET /roles']),
  validateQuery(cursorQuerySchema),
  controller.listRoles,
);
registerRoute(
  tenantRoutes,
  'post',
  '/roles',
  tenantPolicy(tenantRoutePermissions['POST /roles']),
  requireCsrf,
  validateBody(createRoleSchema),
  controller.createRole,
);
registerRoute(
  tenantRoutes,
  'get',
  '/roles/:roleId',
  tenantPolicy(tenantRoutePermissions['GET /roles/:roleId']),
  validateParams(roleIdSchema),
  controller.getRole,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/roles/:roleId',
  tenantPolicy(tenantRoutePermissions['PATCH /roles/:roleId']),
  requireCsrf,
  validateParams(roleIdSchema),
  validateBody(updateRoleSchema),
  controller.updateRole,
);
registerRoute(
  tenantRoutes,
  'delete',
  '/roles/:roleId',
  tenantPolicy(tenantRoutePermissions['DELETE /roles/:roleId']),
  requireCsrf,
  validateParams(roleIdSchema),
  controller.deleteRole,
);

registerRoute(
  tenantRoutes,
  'get',
  '/memberships',
  tenantPolicy('members.directory'),
  validateQuery(cursorQuerySchema),
  people.listMembers,
);
registerRoute(
  tenantRoutes,
  'post',
  '/memberships/me/leave',
  tenantPolicy('organization.view'),
  requireCsrf,
  validateBody(emptyMutationSchema),
  people.leave,
);
registerRoute(
  tenantRoutes,
  'get',
  '/memberships/:memberId',
  tenantPolicy('members.directory'),
  validateParams(memberIdSchema),
  validateQuery(emptyQuerySchema),
  people.getMember,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/memberships/:memberId/role',
  tenantPolicy('members.invite_and_deactivate'),
  requireCsrf,
  validateParams(memberIdSchema),
  validateBody(changeMemberRoleSchema),
  people.changeRole,
);
registerRoute(
  tenantRoutes,
  'post',
  '/memberships/:memberId/deactivate',
  tenantPolicy('members.invite_and_deactivate'),
  requireCsrf,
  validateParams(memberIdSchema),
  validateBody(emptyMutationSchema),
  people.deactivate,
);
registerRoute(
  tenantRoutes,
  'post',
  '/memberships/:memberId/reactivate',
  tenantPolicy('members.invite_and_deactivate'),
  requireCsrf,
  validateParams(memberIdSchema),
  validateBody(emptyMutationSchema),
  people.reactivate,
);
registerRoute(
  tenantRoutes,
  'get',
  '/invitations',
  tenantPolicy('members.invite_and_deactivate'),
  validateQuery(cursorQuerySchema),
  people.listInvitations,
);
registerRoute(
  tenantRoutes,
  'post',
  '/invitations',
  tenantPolicy('members.invite_and_deactivate'),
  requireCsrf,
  validateBody(createInvitationSchema),
  people.createInvitation,
);
registerRoute(
  tenantRoutes,
  'post',
  '/invitations/accept',
  accountPolicy,
  requireCsrf,
  validateBody(acceptInvitationSchema),
  people.acceptInvitation,
);
registerRoute(
  tenantRoutes,
  'post',
  '/invitations/:invitationId/resend',
  tenantPolicy('members.invite_and_deactivate'),
  requireCsrf,
  validateParams(invitationIdSchema),
  validateBody(emptyMutationSchema),
  people.resendInvitation,
);
registerRoute(
  tenantRoutes,
  'post',
  '/invitations/:invitationId/revoke',
  tenantPolicy('members.invite_and_deactivate'),
  requireCsrf,
  validateParams(invitationIdSchema),
  validateBody(emptyMutationSchema),
  people.revokeInvitation,
);
registerRoute(
  tenantRoutes,
  'post',
  '/ownership-transfers',
  tenantPolicy('organization.manage'),
  requireCsrf,
  validateBody(createOwnershipTransferSchema),
  people.startTransfer,
);
registerRoute(
  tenantRoutes,
  'post',
  '/ownership-transfers/:transferId/accept',
  tenantPolicy('organization.view'),
  requireCsrf,
  validateParams(transferIdSchema),
  validateBody(confirmOwnershipTransferSchema),
  people.acceptTransfer,
);
registerRoute(
  tenantRoutes,
  'post',
  '/ownership-transfers/:transferId/cancel',
  tenantPolicy('organization.manage'),
  requireCsrf,
  validateParams(transferIdSchema),
  validateBody(emptyMutationSchema),
  people.cancelTransfer,
);
registerRoute(
  tenantRoutes,
  'post',
  '/ownership-transfers/:transferId/decline',
  tenantPolicy('organization.view'),
  requireCsrf,
  validateParams(transferIdSchema),
  validateBody(emptyMutationSchema),
  people.declineTransfer,
);

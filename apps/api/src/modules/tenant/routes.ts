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
import {
  departmentIdSchema,
  teamIdSchema,
  teamMemberIdSchema,
  leaveIdSchema,
  createDepartmentSchema,
  updateDepartmentSchema,
  createTeamSchema,
  updateTeamSchema,
  addTeamMemberSchema,
  changeMemberDepartmentSchema,
  updateProfileSchema,
  createLeaveSchema,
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
import * as structure from './structure-controller.js';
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
  'GET /memberships/scoped': 'members.view',
  'GET /memberships/:memberId': 'members.view',
  'PATCH /memberships/:memberId/department': 'departments_and_teams.manage',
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
  'GET /departments': 'departments_and_teams.view',
  'POST /departments': 'departments_and_teams.manage',
  'GET /departments/:departmentId': 'departments_and_teams.view',
  'PATCH /departments/:departmentId': 'departments_and_teams.manage',
  'DELETE /departments/:departmentId': 'departments_and_teams.manage',
  'GET /teams': 'departments_and_teams.view',
  'POST /teams': 'departments_and_teams.manage',
  'GET /teams/:teamId': 'departments_and_teams.view',
  'PATCH /teams/:teamId': 'departments_and_teams.manage',
  'DELETE /teams/:teamId': 'departments_and_teams.manage',
  'POST /teams/:teamId/members': 'departments_and_teams.manage',
  'DELETE /teams/:teamId/members/:memberId': 'departments_and_teams.manage',
  'GET /profiles/me': 'profile.self_manage',
  'PATCH /profiles/me': 'profile.self_manage',
  'POST /leave': 'leave.request',
  'GET /leave/mine': 'leave.request',
  'GET /leave/pending': 'leave.approve',
  'POST /leave/:leaveId/approve': 'leave.approve',
  'POST /leave/:leaveId/reject': 'leave.approve',
  'POST /leave/:leaveId/cancel': 'leave.request',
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
    'departments',
    'teams',
    'profiles',
    'leave',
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
  'get',
  '/memberships/scoped',
  tenantPolicy('members.view'),
  validateQuery(cursorQuerySchema),
  people.listScopedMembers,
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
  tenantPolicy('members.view'),
  validateParams(memberIdSchema),
  validateQuery(emptyQuerySchema),
  people.getMember,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/memberships/:memberId/department',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(memberIdSchema),
  validateBody(changeMemberDepartmentSchema),
  structure.changeDepartment,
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

registerRoute(
  tenantRoutes,
  'get',
  '/departments',
  tenantPolicy('departments_and_teams.view'),
  validateQuery(cursorQuerySchema),
  structure.departments,
);
registerRoute(
  tenantRoutes,
  'post',
  '/departments',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateBody(createDepartmentSchema),
  structure.createDepartment,
);
registerRoute(
  tenantRoutes,
  'get',
  '/departments/:departmentId',
  tenantPolicy('departments_and_teams.view'),
  validateParams(departmentIdSchema),
  structure.department,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/departments/:departmentId',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(departmentIdSchema),
  validateBody(updateDepartmentSchema),
  structure.updateDepartment,
);
registerRoute(
  tenantRoutes,
  'delete',
  '/departments/:departmentId',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(departmentIdSchema),
  structure.deleteDepartment,
);
registerRoute(
  tenantRoutes,
  'get',
  '/teams',
  tenantPolicy('departments_and_teams.view'),
  validateQuery(cursorQuerySchema),
  structure.teams,
);
registerRoute(
  tenantRoutes,
  'post',
  '/teams',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateBody(createTeamSchema),
  structure.createTeam,
);
registerRoute(
  tenantRoutes,
  'get',
  '/teams/:teamId',
  tenantPolicy('departments_and_teams.view'),
  validateParams(teamIdSchema),
  structure.team,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/teams/:teamId',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(teamIdSchema),
  validateBody(updateTeamSchema),
  structure.updateTeam,
);
registerRoute(
  tenantRoutes,
  'delete',
  '/teams/:teamId',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(teamIdSchema),
  structure.deleteTeam,
);
registerRoute(
  tenantRoutes,
  'post',
  '/teams/:teamId/members',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(teamIdSchema),
  validateBody(addTeamMemberSchema),
  structure.addTeamMember,
);
registerRoute(
  tenantRoutes,
  'delete',
  '/teams/:teamId/members/:memberId',
  tenantPolicy('departments_and_teams.manage'),
  requireCsrf,
  validateParams(teamMemberIdSchema),
  structure.removeTeamMember,
);
registerRoute(
  tenantRoutes,
  'get',
  '/profiles/me',
  tenantPolicy('profile.self_manage'),
  structure.profile,
);
registerRoute(
  tenantRoutes,
  'patch',
  '/profiles/me',
  tenantPolicy('profile.self_manage'),
  requireCsrf,
  validateBody(updateProfileSchema),
  structure.updateProfile,
);
registerRoute(
  tenantRoutes,
  'post',
  '/leave',
  tenantPolicy('leave.request'),
  requireCsrf,
  validateBody(createLeaveSchema),
  structure.createLeave,
);
registerRoute(
  tenantRoutes,
  'get',
  '/leave/mine',
  tenantPolicy('leave.request'),
  validateQuery(cursorQuerySchema),
  structure.leaveMine,
);
registerRoute(
  tenantRoutes,
  'get',
  '/leave/pending',
  tenantPolicy('leave.approve'),
  validateQuery(cursorQuerySchema),
  structure.leavePending,
);
registerRoute(
  tenantRoutes,
  'post',
  '/leave/:leaveId/approve',
  tenantPolicy('leave.approve'),
  requireCsrf,
  validateParams(leaveIdSchema),
  validateBody(emptyMutationSchema),
  structure.decideLeave,
);
registerRoute(
  tenantRoutes,
  'post',
  '/leave/:leaveId/reject',
  tenantPolicy('leave.approve'),
  requireCsrf,
  validateParams(leaveIdSchema),
  validateBody(emptyMutationSchema),
  structure.decideLeave,
);
registerRoute(
  tenantRoutes,
  'post',
  '/leave/:leaveId/cancel',
  tenantPolicy('leave.request'),
  requireCsrf,
  validateParams(leaveIdSchema),
  validateBody(emptyMutationSchema),
  structure.decideLeave,
);

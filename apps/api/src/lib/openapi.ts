import { z } from 'zod';
import {
  apiErrorResponseSchema,
  healthResponseSchema,
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  emailRequestSchema,
  acceptedResponseSchema,
  verifiedResponseSchema,
  sessionResponseSchema,
  csrfResponseSchema,
  sessionsResponseSchema,
  revokedResponseSchema,
  logoutResponseSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  mfaSetupSchema,
  mfaConfirmSchema,
  mfaChallengeSchema,
  mfaDisableSchema,
  mfaRegenerateSchema,
  loginResponseSchema,
  resetPasswordResponseSchema,
  changePasswordResponseSchema,
  mfaSetupResponseSchema,
  mfaEnabledResponseSchema,
  mfaChallengeResponseSchema,
  mfaDisabledResponseSchema,
  mfaRegenerateResponseSchema,
  createOrganizationSchema,
  updateOrganizationSchema,
  switchOrganizationSchema,
  createRoleSchema,
  updateRoleSchema,
  organizationListResponseSchema,
  createOrganizationResponseSchema,
  currentOrganizationResponseSchema,
  updateOrganizationResponseSchema,
  switchOrganizationResponseSchema,
  roleResponseSchema,
  roleListResponseSchema,
  deletedRoleResponseSchema,
  memberListResponseSchema,
  memberResponseSchema,
  changedMemberResponseSchema,
  leftOrganizationResponseSchema,
  invitationListResponseSchema,
  createdInvitationResponseSchema,
  acceptedInvitationResponseSchema,
  createdTransferResponseSchema,
  finishedTransferResponseSchema,
  createInvitationSchema,
  acceptInvitationSchema,
  changeMemberRoleSchema,
  createOwnershipTransferSchema,
  confirmOwnershipTransferSchema,
  createDepartmentSchema,
  updateDepartmentSchema,
  createTeamSchema,
  updateTeamSchema,
  addTeamMemberSchema,
  changeMemberDepartmentSchema,
  updateProfileSchema,
  createLeaveSchema,
  scopedMemberListResponseSchema,
  departmentResponseSchema,
  departmentListResponseSchema,
  teamResponseSchema,
  teamListResponseSchema,
  deletedStructureResponseSchema,
  changedStructureResponseSchema,
  profileResponseSchema,
  leaveResponseSchema,
  leaveListResponseSchema,
  leaveDecisionResponseSchema,
} from '@kaaryasthan/shared';
const schema = (value: z.ZodType) =>
  z.toJSONSchema(value, { target: 'openapi-3.0' });
const pathParameter = (name: string) => [
  { in: 'path', name, required: true, schema: { type: 'string' } },
];
const pageParameters = [
  { in: 'query', name: 'cursor', schema: { type: 'string' } },
  { in: 'query', name: 'limit', schema: { type: 'integer' } },
];
const authResponse = (value: z.ZodType) => ({
  description: 'Successful auth response',
  content: { 'application/json': { schema: schema(value) } },
});
const authPost = (
  summary: string,
  body: z.ZodType | undefined,
  result: z.ZodType,
  status = '200',
) => ({
  summary,
  ...(body
    ? {
        requestBody: {
          required: true,
          content: { 'application/json': { schema: schema(body) } },
        },
      }
    : {}),
  responses: {
    [status]: authResponse(result),
    '400': unavailable,
    '401': unavailable,
    '403': unavailable,
    '429': rateLimited,
  },
});

const success = {
  description: 'Service is available',
  content: {
    'application/json': {
      schema: z.toJSONSchema(healthResponseSchema, { target: 'openapi-3.0' }),
    },
  },
};
const unavailable = {
  description: 'Database is unavailable',
  content: {
    'application/json': {
      schema: z.toJSONSchema(apiErrorResponseSchema, { target: 'openapi-3.0' }),
    },
  },
};
const rateLimited = {
  description: 'Client rate limit exceeded',
  content: {
    'application/json': {
      schema: z.toJSONSchema(apiErrorResponseSchema, { target: 'openapi-3.0' }),
    },
  },
};

export const openApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Kaaryasthan API', version: '0.1.0' },
  paths: {
    '/api/v1/organizations': {
      get: {
        summary: 'List active organizations',
        parameters: [
          { in: 'query', name: 'cursor', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer' } },
        ],
        responses: { '200': authResponse(organizationListResponseSchema) },
      },
      post: authPost(
        'Create organization',
        createOrganizationSchema,
        createOrganizationResponseSchema,
        '201',
      ),
    },
    '/api/v1/organizations/current': {
      get: {
        summary: 'Current organization',
        responses: { '200': authResponse(currentOrganizationResponseSchema) },
      },
      patch: authPost(
        'Update current organization',
        updateOrganizationSchema,
        updateOrganizationResponseSchema,
      ),
    },
    '/api/v1/organizations/switch': {
      post: authPost(
        'Switch active organization',
        switchOrganizationSchema,
        switchOrganizationResponseSchema,
      ),
    },
    '/api/v1/roles': {
      get: {
        summary: 'List organization roles',
        parameters: [
          { in: 'query', name: 'cursor', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer' } },
        ],
        responses: { '200': authResponse(roleListResponseSchema) },
      },
      post: authPost(
        'Create custom role',
        createRoleSchema,
        roleResponseSchema,
        '201',
      ),
    },
    '/api/v1/roles/{roleId}': {
      get: {
        summary: 'Get visible role',
        parameters: [
          {
            in: 'path',
            name: 'roleId',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: { '200': authResponse(roleResponseSchema) },
      },
      patch: authPost(
        'Update custom role',
        updateRoleSchema,
        roleResponseSchema,
      ),
      delete: {
        summary: 'Delete custom role',
        responses: { '200': authResponse(deletedRoleResponseSchema) },
      },
    },
    '/api/v1/memberships': {
      get: {
        summary: 'List member directory',
        parameters: pageParameters,
        responses: { '200': authResponse(memberListResponseSchema) },
      },
    },
    '/api/v1/memberships/scoped': {
      get: {
        summary: 'List scoped member details',
        parameters: pageParameters,
        responses: { '200': authResponse(scopedMemberListResponseSchema) },
      },
    },
    '/api/v1/memberships/{memberId}/department': {
      parameters: pathParameter('memberId'),
      patch: authPost(
        'Change member department',
        changeMemberDepartmentSchema,
        changedStructureResponseSchema,
      ),
    },
    '/api/v1/memberships/me/leave': {
      post: authPost(
        'Leave the active organization',
        undefined,
        leftOrganizationResponseSchema,
      ),
    },
    '/api/v1/memberships/{memberId}': {
      parameters: pathParameter('memberId'),
      get: {
        summary: 'Get visible member',
        responses: { '200': authResponse(memberResponseSchema) },
      },
    },
    '/api/v1/memberships/{memberId}/role': {
      parameters: pathParameter('memberId'),
      patch: authPost(
        'Change member role',
        changeMemberRoleSchema,
        changedMemberResponseSchema,
      ),
    },
    '/api/v1/memberships/{memberId}/deactivate': {
      parameters: pathParameter('memberId'),
      post: authPost(
        'Deactivate member',
        undefined,
        changedMemberResponseSchema,
      ),
    },
    '/api/v1/memberships/{memberId}/reactivate': {
      parameters: pathParameter('memberId'),
      post: authPost(
        'Reactivate member',
        undefined,
        changedMemberResponseSchema,
      ),
    },
    '/api/v1/invitations': {
      get: {
        summary: 'List invitations',
        parameters: pageParameters,
        responses: { '200': authResponse(invitationListResponseSchema) },
      },
      post: authPost(
        'Invite a member',
        createInvitationSchema,
        createdInvitationResponseSchema,
        '202',
      ),
    },
    '/api/v1/invitations/accept': {
      post: authPost(
        'Accept an invitation',
        acceptInvitationSchema,
        acceptedInvitationResponseSchema,
        '202',
      ),
    },
    '/api/v1/invitations/{invitationId}/resend': {
      parameters: pathParameter('invitationId'),
      post: authPost(
        'Resend invitation',
        undefined,
        acceptedInvitationResponseSchema,
        '202',
      ),
    },
    '/api/v1/invitations/{invitationId}/revoke': {
      parameters: pathParameter('invitationId'),
      post: authPost(
        'Revoke invitation',
        undefined,
        acceptedInvitationResponseSchema,
        '202',
      ),
    },
    '/api/v1/ownership-transfers': {
      post: authPost(
        'Initiate ownership transfer',
        createOwnershipTransferSchema,
        createdTransferResponseSchema,
        '201',
      ),
    },
    '/api/v1/ownership-transfers/{transferId}/accept': {
      parameters: pathParameter('transferId'),
      post: authPost(
        'Accept ownership transfer',
        confirmOwnershipTransferSchema,
        finishedTransferResponseSchema,
      ),
    },
    '/api/v1/ownership-transfers/{transferId}/cancel': {
      parameters: pathParameter('transferId'),
      post: authPost(
        'Cancel ownership transfer',
        undefined,
        finishedTransferResponseSchema,
      ),
    },
    '/api/v1/ownership-transfers/{transferId}/decline': {
      parameters: pathParameter('transferId'),
      post: authPost(
        'Decline ownership transfer',
        undefined,
        finishedTransferResponseSchema,
      ),
    },
    '/api/v1/departments': {
      get: {
        summary: 'List departments',
        parameters: pageParameters,
        responses: { '200': authResponse(departmentListResponseSchema) },
      },
      post: authPost(
        'Create department',
        createDepartmentSchema,
        departmentResponseSchema,
        '201',
      ),
    },
    '/api/v1/departments/{departmentId}': {
      parameters: pathParameter('departmentId'),
      get: {
        summary: 'Get department',
        responses: { '200': authResponse(departmentResponseSchema) },
      },
      patch: authPost(
        'Update department',
        updateDepartmentSchema,
        departmentResponseSchema,
      ),
      delete: {
        summary: 'Delete department',
        responses: { '200': authResponse(deletedStructureResponseSchema) },
      },
    },
    '/api/v1/teams': {
      get: {
        summary: 'List teams',
        parameters: pageParameters,
        responses: { '200': authResponse(teamListResponseSchema) },
      },
      post: authPost(
        'Create team',
        createTeamSchema,
        teamResponseSchema,
        '201',
      ),
    },
    '/api/v1/teams/{teamId}': {
      parameters: pathParameter('teamId'),
      get: {
        summary: 'Get team',
        responses: { '200': authResponse(teamResponseSchema) },
      },
      patch: authPost('Update team', updateTeamSchema, teamResponseSchema),
      delete: {
        summary: 'Delete team',
        responses: { '200': authResponse(deletedStructureResponseSchema) },
      },
    },
    '/api/v1/teams/{teamId}/members': {
      parameters: pathParameter('teamId'),
      post: authPost(
        'Add team member',
        addTeamMemberSchema,
        changedStructureResponseSchema,
      ),
    },
    '/api/v1/teams/{teamId}/members/{memberId}': {
      parameters: [...pathParameter('teamId'), ...pathParameter('memberId')],
      delete: {
        summary: 'Remove team member',
        responses: { '200': authResponse(changedStructureResponseSchema) },
      },
    },
    '/api/v1/profiles/me': {
      get: {
        summary: 'Get own member profile',
        responses: { '200': authResponse(profileResponseSchema) },
      },
      patch: authPost(
        'Update own member profile',
        updateProfileSchema,
        profileResponseSchema,
      ),
    },
    '/api/v1/leave': {
      post: authPost(
        'Request leave',
        createLeaveSchema,
        leaveResponseSchema,
        '201',
      ),
    },
    '/api/v1/leave/mine': {
      get: {
        summary: 'List own leave',
        parameters: pageParameters,
        responses: { '200': authResponse(leaveListResponseSchema) },
      },
    },
    '/api/v1/leave/pending': {
      get: {
        summary: 'List leave awaiting decision in scope',
        parameters: pageParameters,
        responses: { '200': authResponse(leaveListResponseSchema) },
      },
    },
    '/api/v1/leave/{leaveId}/approve': {
      parameters: pathParameter('leaveId'),
      post: authPost('Approve leave', undefined, leaveDecisionResponseSchema),
    },
    '/api/v1/leave/{leaveId}/reject': {
      parameters: pathParameter('leaveId'),
      post: authPost('Reject leave', undefined, leaveDecisionResponseSchema),
    },
    '/api/v1/leave/{leaveId}/cancel': {
      parameters: pathParameter('leaveId'),
      post: authPost('Cancel leave', undefined, leaveDecisionResponseSchema),
    },
    '/api/v1/auth/csrf': {
      get: {
        summary: 'Issue CSRF token',
        responses: { '200': authResponse(csrfResponseSchema) },
      },
    },
    '/api/v1/auth/register': {
      post: authPost(
        'Register global account',
        registerSchema,
        acceptedResponseSchema,
        '202',
      ),
    },
    '/api/v1/auth/verify-email/resend': {
      post: authPost(
        'Resend verification email',
        emailRequestSchema,
        acceptedResponseSchema,
        '202',
      ),
    },
    '/api/v1/auth/verify-email': {
      post: authPost('Verify email', verifyEmailSchema, verifiedResponseSchema),
    },
    '/api/v1/auth/login': {
      post: authPost('Log in', loginSchema, loginResponseSchema),
    },
    '/api/v1/auth/forgot-password': {
      post: authPost(
        'Request password reset',
        forgotPasswordSchema,
        acceptedResponseSchema,
        '202',
      ),
    },
    '/api/v1/auth/reset-password': {
      post: authPost(
        'Reset password',
        resetPasswordSchema,
        resetPasswordResponseSchema,
      ),
    },
    '/api/v1/auth/change-password': {
      post: authPost(
        'Change password',
        changePasswordSchema,
        changePasswordResponseSchema,
      ),
    },
    '/api/v1/auth/2fa/setup': {
      post: authPost(
        'Start TOTP setup',
        mfaSetupSchema,
        mfaSetupResponseSchema,
      ),
    },
    '/api/v1/auth/2fa/setup/confirm': {
      post: authPost(
        'Confirm TOTP setup',
        mfaConfirmSchema,
        mfaEnabledResponseSchema,
      ),
    },
    '/api/v1/auth/2fa/challenge': {
      post: authPost(
        'Complete second factor',
        mfaChallengeSchema,
        mfaChallengeResponseSchema,
      ),
    },
    '/api/v1/auth/2fa/disable': {
      post: authPost(
        'Disable TOTP',
        mfaDisableSchema,
        mfaDisabledResponseSchema,
      ),
    },
    '/api/v1/auth/2fa/recovery-codes/regenerate': {
      post: authPost(
        'Regenerate recovery codes',
        mfaRegenerateSchema,
        mfaRegenerateResponseSchema,
      ),
    },
    '/api/v1/auth/refresh': {
      post: authPost('Rotate refresh token', undefined, sessionResponseSchema),
    },
    '/api/v1/auth/logout': {
      post: authPost('Log out', undefined, logoutResponseSchema),
    },
    '/api/v1/auth/me': {
      get: {
        summary: 'Current account and session',
        responses: { '200': authResponse(sessionResponseSchema) },
      },
    },
    '/api/v1/auth/sessions': {
      get: {
        summary: 'List current devices',
        responses: { '200': authResponse(sessionsResponseSchema) },
      },
    },
    '/api/v1/auth/sessions/{sessionId}': {
      delete: {
        summary: 'Revoke device',
        parameters: [
          {
            in: 'path',
            name: 'sessionId',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: { '200': authResponse(revokedResponseSchema) },
      },
    },
    '/api/v1/health': {
      get: {
        summary: 'API health',
        responses: { '200': success, '429': rateLimited },
      },
    },
    '/api/v1/ready': {
      get: {
        summary: 'Database readiness',
        responses: { '200': success, '429': rateLimited, '503': unavailable },
      },
    },
    '/api/v1/openapi.json': {
      get: {
        summary: 'OpenAPI document',
        responses: {
          '200': { description: 'Raw OpenAPI 3.0 document' },
          '429': rateLimited,
        },
      },
    },
  },
};

import { beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import { useInMemoryDatabase } from '../test/mongo.js';
import { routeLayers, type RoutePolicy } from './route-policy.js';
import { authRoutes } from '../modules/auth/routes.js';
import { setTestMailer, type MailMessage } from '../lib/auth-mailer.js';
import { setTestAuthRateStore } from './auth-rate-limit.js';
import {
  Membership,
  Role,
  Invitation,
  OwnershipTransfer,
  Department,
  Team,
  Leave,
} from '../modules/tenant/models.js';
import { Session, User } from '../modules/auth/models.js';

useInMemoryDatabase();
type Method = 'get' | 'post' | 'patch' | 'delete';
type Layer = {
  route?: {
    path: string;
    methods: Partial<Record<Method, boolean>>;
    policy?: RoutePolicy;
  };
  handle?: { stack?: Layer[] };
};
type Context = {
  ownOrg: string;
  foreignOrg: string;
  ownRole: string;
  foreignRole: string;
  foreignMember: string;
  foreignInvitation: string;
  foreignTransfer: string;
  foreignDepartment: string;
  foreignTeam: string;
  foreignLeave: string;
  foreignToken: string;
};
type Fixture = (ctx: Context) => {
  path: string;
  body?: object;
  foreignPath?: string;
  foreignBody?: object;
};
const password = 'Strong testing password 34!';
const fixtures: Record<string, Fixture> = {
  'GET /api/v1/health': () => ({ path: '/api/v1/health' }),
  'GET /api/v1/ready': () => ({ path: '/api/v1/ready' }),
  'GET /api/v1/openapi.json': () => ({ path: '/api/v1/openapi.json' }),
  'GET /api/v1/auth/csrf': () => ({ path: '/api/v1/auth/csrf' }),
  'POST /api/v1/auth/register': () => ({ path: '/api/v1/auth/register' }),
  'POST /api/v1/auth/verify-email/resend': () => ({
    path: '/api/v1/auth/verify-email/resend',
  }),
  'POST /api/v1/auth/verify-email': () => ({
    path: '/api/v1/auth/verify-email',
  }),
  'POST /api/v1/auth/login': () => ({ path: '/api/v1/auth/login' }),
  'POST /api/v1/auth/refresh': () => ({ path: '/api/v1/auth/refresh' }),
  'POST /api/v1/auth/logout': () => ({ path: '/api/v1/auth/logout' }),
  'POST /api/v1/auth/forgot-password': () => ({
    path: '/api/v1/auth/forgot-password',
  }),
  'POST /api/v1/auth/reset-password': () => ({
    path: '/api/v1/auth/reset-password',
  }),
  'POST /api/v1/auth/change-password': () => ({
    path: '/api/v1/auth/change-password',
  }),
  'POST /api/v1/auth/2fa/setup': () => ({ path: '/api/v1/auth/2fa/setup' }),
  'POST /api/v1/auth/2fa/setup/confirm': () => ({
    path: '/api/v1/auth/2fa/setup/confirm',
  }),
  'POST /api/v1/auth/2fa/challenge': () => ({
    path: '/api/v1/auth/2fa/challenge',
  }),
  'POST /api/v1/auth/2fa/disable': () => ({ path: '/api/v1/auth/2fa/disable' }),
  'POST /api/v1/auth/2fa/recovery-codes/regenerate': () => ({
    path: '/api/v1/auth/2fa/recovery-codes/regenerate',
  }),
  'GET /api/v1/auth/me': () => ({ path: '/api/v1/auth/me' }),
  'GET /api/v1/auth/sessions': () => ({ path: '/api/v1/auth/sessions' }),
  'DELETE /api/v1/auth/sessions/:sessionId': () => ({
    path: `/api/v1/auth/sessions/${new mongoose.Types.ObjectId()}`,
  }),
  'POST /api/v1/organizations': () => ({
    path: '/api/v1/organizations',
    body: { name: 'Matrix', slug: 'matrix' },
  }),
  'GET /api/v1/organizations': () => ({ path: '/api/v1/organizations' }),
  'GET /api/v1/organizations/current': () => ({
    path: '/api/v1/organizations/current',
  }),
  'PATCH /api/v1/organizations/current': () => ({
    path: '/api/v1/organizations/current',
    body: { name: 'Matrix' },
  }),
  'POST /api/v1/organizations/switch': (ctx) => ({
    path: '/api/v1/organizations/switch',
    body: { organizationId: ctx.ownOrg },
    foreignBody: { organizationId: ctx.foreignOrg },
  }),
  'GET /api/v1/roles': () => ({ path: '/api/v1/roles' }),
  'POST /api/v1/roles': () => ({
    path: '/api/v1/roles',
    body: { name: 'Matrix', rank: 200, grants: {} },
  }),
  'GET /api/v1/roles/:roleId': (ctx) => ({
    path: `/api/v1/roles/${ctx.ownRole}`,
    foreignPath: `/api/v1/roles/${ctx.foreignRole}`,
  }),
  'PATCH /api/v1/roles/:roleId': (ctx) => ({
    path: `/api/v1/roles/${ctx.ownRole}`,
    body: { name: 'Matrix' },
    foreignPath: `/api/v1/roles/${ctx.foreignRole}`,
  }),
  'DELETE /api/v1/roles/:roleId': (ctx) => ({
    path: `/api/v1/roles/${ctx.ownRole}`,
    foreignPath: `/api/v1/roles/${ctx.foreignRole}`,
  }),
  'GET /api/v1/memberships': () => ({ path: '/api/v1/memberships' }),
  'GET /api/v1/memberships/scoped': () => ({
    path: '/api/v1/memberships/scoped',
  }),
  'GET /api/v1/memberships/:memberId': (ctx) => ({
    path: `/api/v1/memberships/${ctx.foreignMember}`,
    foreignPath: `/api/v1/memberships/${ctx.foreignMember}`,
  }),
  'PATCH /api/v1/memberships/:memberId/role': (ctx) => ({
    path: `/api/v1/memberships/${ctx.foreignMember}/role`,
    body: { roleId: ctx.ownRole },
    foreignPath: `/api/v1/memberships/${ctx.foreignMember}/role`,
  }),
  'PATCH /api/v1/memberships/:memberId/department': (ctx) => ({
    path: `/api/v1/memberships/${ctx.foreignMember}/department`,
    body: { departmentId: ctx.foreignDepartment },
    foreignPath: `/api/v1/memberships/${ctx.foreignMember}/department`,
  }),
  'POST /api/v1/memberships/:memberId/deactivate': (ctx) => ({
    path: `/api/v1/memberships/${ctx.foreignMember}/deactivate`,
    foreignPath: `/api/v1/memberships/${ctx.foreignMember}/deactivate`,
  }),
  'POST /api/v1/memberships/:memberId/reactivate': (ctx) => ({
    path: `/api/v1/memberships/${ctx.foreignMember}/reactivate`,
    foreignPath: `/api/v1/memberships/${ctx.foreignMember}/reactivate`,
  }),
  'POST /api/v1/memberships/me/leave': () => ({
    path: '/api/v1/memberships/me/leave',
  }),
  'GET /api/v1/invitations': () => ({ path: '/api/v1/invitations' }),
  'POST /api/v1/invitations': (ctx) => ({
    path: '/api/v1/invitations',
    body: { email: 'matrix@example.com', roleId: ctx.ownRole },
  }),
  'POST /api/v1/invitations/:invitationId/resend': (ctx) => ({
    path: `/api/v1/invitations/${ctx.foreignInvitation}/resend`,
    foreignPath: `/api/v1/invitations/${ctx.foreignInvitation}/resend`,
  }),
  'POST /api/v1/invitations/:invitationId/revoke': (ctx) => ({
    path: `/api/v1/invitations/${ctx.foreignInvitation}/revoke`,
    foreignPath: `/api/v1/invitations/${ctx.foreignInvitation}/revoke`,
  }),
  'POST /api/v1/invitations/accept': (ctx) => ({
    path: '/api/v1/invitations/accept',
    body: { token: ctx.foreignToken },
  }),
  'POST /api/v1/ownership-transfers': (ctx) => ({
    path: '/api/v1/ownership-transfers',
    body: { memberId: ctx.foreignMember, password },
    foreignBody: { memberId: ctx.foreignMember, password },
  }),
  'POST /api/v1/ownership-transfers/:transferId/accept': (ctx) => ({
    path: `/api/v1/ownership-transfers/${ctx.foreignTransfer}/accept`,
    body: { password },
    foreignPath: `/api/v1/ownership-transfers/${ctx.foreignTransfer}/accept`,
  }),
  'POST /api/v1/ownership-transfers/:transferId/cancel': (ctx) => ({
    path: `/api/v1/ownership-transfers/${ctx.foreignTransfer}/cancel`,
    foreignPath: `/api/v1/ownership-transfers/${ctx.foreignTransfer}/cancel`,
  }),
  'POST /api/v1/ownership-transfers/:transferId/decline': (ctx) => ({
    path: `/api/v1/ownership-transfers/${ctx.foreignTransfer}/decline`,
    foreignPath: `/api/v1/ownership-transfers/${ctx.foreignTransfer}/decline`,
  }),
  'GET /api/v1/departments': () => ({ path: '/api/v1/departments' }),
  'POST /api/v1/departments': () => ({
    path: '/api/v1/departments',
    body: { name: 'Matrix Department' },
  }),
  'GET /api/v1/departments/:departmentId': (ctx) => ({
    path: `/api/v1/departments/${ctx.foreignDepartment}`,
    foreignPath: `/api/v1/departments/${ctx.foreignDepartment}`,
  }),
  'PATCH /api/v1/departments/:departmentId': (ctx) => ({
    path: `/api/v1/departments/${ctx.foreignDepartment}`,
    body: { name: 'Updated' },
    foreignPath: `/api/v1/departments/${ctx.foreignDepartment}`,
  }),
  'DELETE /api/v1/departments/:departmentId': (ctx) => ({
    path: `/api/v1/departments/${ctx.foreignDepartment}`,
    foreignPath: `/api/v1/departments/${ctx.foreignDepartment}`,
  }),
  'GET /api/v1/teams': () => ({ path: '/api/v1/teams' }),
  'POST /api/v1/teams': (ctx) => ({
    path: '/api/v1/teams',
    body: { departmentId: ctx.foreignDepartment, name: 'Matrix Team' },
    foreignBody: { departmentId: ctx.foreignDepartment, name: 'Matrix Team' },
  }),
  'GET /api/v1/teams/:teamId': (ctx) => ({
    path: `/api/v1/teams/${ctx.foreignTeam}`,
    foreignPath: `/api/v1/teams/${ctx.foreignTeam}`,
  }),
  'PATCH /api/v1/teams/:teamId': (ctx) => ({
    path: `/api/v1/teams/${ctx.foreignTeam}`,
    body: { name: 'Updated' },
    foreignPath: `/api/v1/teams/${ctx.foreignTeam}`,
  }),
  'DELETE /api/v1/teams/:teamId': (ctx) => ({
    path: `/api/v1/teams/${ctx.foreignTeam}`,
    foreignPath: `/api/v1/teams/${ctx.foreignTeam}`,
  }),
  'POST /api/v1/teams/:teamId/members': (ctx) => ({
    path: `/api/v1/teams/${ctx.foreignTeam}/members`,
    body: { memberId: ctx.foreignMember },
    foreignPath: `/api/v1/teams/${ctx.foreignTeam}/members`,
  }),
  'DELETE /api/v1/teams/:teamId/members/:memberId': (ctx) => ({
    path: `/api/v1/teams/${ctx.foreignTeam}/members/${ctx.foreignMember}`,
    foreignPath: `/api/v1/teams/${ctx.foreignTeam}/members/${ctx.foreignMember}`,
  }),
  'GET /api/v1/profiles/me': () => ({ path: '/api/v1/profiles/me' }),
  'PATCH /api/v1/profiles/me': () => ({
    path: '/api/v1/profiles/me',
    body: { timezone: 'Asia/Kolkata' },
  }),
  'POST /api/v1/leave': () => ({
    path: '/api/v1/leave',
    body: { startDate: '2027-01-01', endDate: '2027-01-02' },
  }),
  'GET /api/v1/leave/mine': () => ({ path: '/api/v1/leave/mine' }),
  'GET /api/v1/leave/pending': () => ({ path: '/api/v1/leave/pending' }),
  'POST /api/v1/leave/:leaveId/approve': (ctx) => ({
    path: `/api/v1/leave/${ctx.foreignLeave}/approve`,
    foreignPath: `/api/v1/leave/${ctx.foreignLeave}/approve`,
  }),
  'POST /api/v1/leave/:leaveId/reject': (ctx) => ({
    path: `/api/v1/leave/${ctx.foreignLeave}/reject`,
    foreignPath: `/api/v1/leave/${ctx.foreignLeave}/reject`,
  }),
  'POST /api/v1/leave/:leaveId/cancel': (ctx) => ({
    path: `/api/v1/leave/${ctx.foreignLeave}/cancel`,
    foreignPath: `/api/v1/leave/${ctx.foreignLeave}/cancel`,
  }),
};
function collect(layers: Layer[]): Layer['route'][] {
  return layers.flatMap((layer) => [
    ...(layer.route ? [layer.route] : []),
    ...collect(layer.handle?.stack ?? []),
  ]);
}
const authPaths = new Set(
  collect(routeLayers(authRoutes) as Layer[]).map((route) => route!.path),
);
const routes = collect(routeLayers(app) as Layer[]).flatMap((route) =>
  Object.entries(route!.methods)
    .filter(([, enabled]) => enabled)
    .map(([method]) => ({
      key: `${method.toUpperCase()} ${route!.path.startsWith('/api/v1') ? route!.path : `/api/v1${authPaths.has(route!.path) ? '/auth' : ''}${route!.path}`}`,
      method: method as Method,
      policy: route!.policy,
    })),
);
const messages: MailMessage[] = [];
let owner: Awaited<ReturnType<typeof account>>;
let outsider: Awaited<ReturnType<typeof account>>;
let restricted: Awaited<ReturnType<typeof account>>;
let ctx: Context;
async function account(email: string) {
  const agent = request.agent(app);
  let csrf = (await agent.get('/api/v1/auth/csrf')).body.data
    .csrfToken as string;
  const start = messages.length;
  expect(
    (
      await agent
        .post('/api/v1/auth/register')
        .set('X-CSRF-Token', csrf)
        .send({ email, displayName: email.split('@')[0], password })
    ).status,
  ).toBe(202);
  const token = new URL(messages[start]!.text.split(' ').at(-1)!).hash.replace(
    '#token=',
    '',
  );
  expect(
    (
      await agent
        .post('/api/v1/auth/verify-email')
        .set('X-CSRF-Token', csrf)
        .send({ token })
    ).status,
  ).toBe(200);
  expect(
    (
      await agent
        .post('/api/v1/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ email, password })
    ).status,
  ).toBe(200);
  csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken as string;
  return { agent, csrf, email };
}
async function createOrg(
  person: Awaited<ReturnType<typeof account>>,
  slug: string,
) {
  const result = await person.agent
    .post('/api/v1/organizations')
    .set('X-CSRF-Token', person.csrf)
    .send({ name: slug, slug });
  expect(result.status).toBe(201);
  return result.body.data.organization.id as string;
}
beforeAll(async () => {
  process.env.WEB_PUBLIC_URL = 'http://localhost:3000';
  setTestMailer({
    async send(message) {
      messages.push(message);
    },
  });
  setTestAuthRateStore({
    async incr() {
      return 1;
    },
    async expire() {
      return 1;
    },
    async get() {
      return null;
    },
    async set() {
      return 'OK';
    },
  });
  owner = await account('matrix-owner@example.com');
  outsider = await account('matrix-outsider@example.com');
  restricted = await account('matrix-restricted@example.com');
  const ownOrg = await createOrg(owner, 'matrix-own');
  const foreignOrg = await createOrg(outsider, 'matrix-foreign');
  const ownRole = String(
    (await Role.findOne({ organizationId: ownOrg, builtInKey: 'Member' }))!._id,
  );
  const foreignRole = String(
    (await Role.findOne({ organizationId: foreignOrg, builtInKey: 'Member' }))!
      ._id,
  );
  const foreignMember = String(
    (await Membership.findOne({ organizationId: foreignOrg, isOwner: true }))!
      ._id,
  );
  const foreignInvitation = String(
    (
      await Invitation.create({
        organizationId: foreignOrg,
        inviterId: new mongoose.Types.ObjectId(),
        emailLookupHmac: 'matrix-lookup',
        emailEncrypted: { keyVersion: 1, value: 'matrix' },
        roleId: foreignRole,
        tokenPrefix: 'matrix-prefix',
        tokenHmac: 'matrix-hmac',
        keyVersion: 1,
        state: 'pending',
        expiresAt: new Date(Date.now() + 3600000),
      })
    )._id,
  );
  const foreignTransfer = String(
    (
      await OwnershipTransfer.create({
        organizationId: foreignOrg,
        initiatorId: new mongoose.Types.ObjectId(),
        targetId: new mongoose.Types.ObjectId(),
        state: 'pending',
        expiresAt: new Date(Date.now() + 3600000),
      })
    )._id,
  );
  const foreignDepartment = String(
    (
      await Department.create({
        organizationId: foreignOrg,
        name: 'Foreign',
        nameCanonical: 'foreign',
        deletedAt: null,
      })
    )._id,
  );
  const foreignTeam = String(
    (
      await Team.create({
        organizationId: foreignOrg,
        departmentId: foreignDepartment,
        name: 'Foreign',
        nameCanonical: 'foreign',
        memberIds: [],
        deletedAt: null,
      })
    )._id,
  );
  const foreignLeave = String(
    (
      await Leave.create({
        organizationId: foreignOrg,
        userId: new mongoose.Types.ObjectId(),
        startDate: '2027-01-01',
        endDate: '2027-01-02',
        timezone: 'Asia/Kolkata',
        status: 'pending',
      })
    )._id,
  );
  const lowRole = await Role.create({
    organizationId: ownOrg,
    name: 'No access',
    nameCanonical: 'no access',
    rank: 150,
    grants: {},
    creatorId: new mongoose.Types.ObjectId(),
  });
  const lowUser = await User.findOne({ displayName: 'matrix-restricted' });
  await Membership.create({
    organizationId: ownOrg,
    userId: lowUser!._id,
    roleId: lowRole._id,
    status: 'active',
    joinedAt: new Date(),
  });
  await Session.updateMany(
    { userId: lowUser!._id },
    { $set: { activeOrganizationId: ownOrg } },
  );
  ctx = {
    ownOrg,
    foreignOrg,
    ownRole,
    foreignRole,
    foreignMember,
    foreignInvitation,
    foreignTransfer,
    foreignDepartment,
    foreignTeam,
    foreignLeave,
    foreignToken: 'invalid-foreign-token',
  };
});
describe('real route security matrix', () => {
  it('has exactly one fixture for every registered route', () => {
    expect(routes.map((route) => route.key).sort()).toEqual(
      Object.keys(fixtures).sort(),
    );
    expect(routes.every((route) => route.policy)).toBe(true);
  });
  it.each(routes)('$key', async ({ key, method, policy }) => {
    const fixture = fixtures[key]!(ctx);
    if (policy?.kind !== 'public') {
      const guest = request.agent(app);
      const csrf = (await guest.get('/api/v1/auth/csrf')).body.data
        .csrfToken as string;
      const response = await guest[method](fixture.path)
        .set('X-CSRF-Token', csrf)
        .send(fixture.body ?? {});
      expect(response.status, `${key}: unauthenticated`).toBe(401);
    }
    if (policy?.kind === 'tenant') {
      const denied = await restricted.agent[method](fixture.path)
        .set('X-CSRF-Token', restricted.csrf)
        .send(fixture.body ?? {});
      expect([403, 404], `${key}: permission`).toContain(denied.status);
    }
    if (fixture.foreignPath || fixture.foreignBody) {
      const foreign = await owner.agent[method](
        fixture.foreignPath ?? fixture.path,
      )
        .set('X-CSRF-Token', owner.csrf)
        .send(fixture.foreignBody ?? fixture.body ?? {});
      expect(foreign.status, `${key}: foreign resource`).toBe(404);
    }
    if (method !== 'get') {
      const noCsrf = await owner.agent[method](fixture.path).send(
        fixture.body ?? {},
      );
      expect(noCsrf.status, `${key}: CSRF`).toBe(403);
    }
  });
});

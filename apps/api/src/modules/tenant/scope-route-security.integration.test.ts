import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { builtInGrants, type PermissionKey } from '@kaaryasthan/shared';
import app from '../../app.js';
import { useInMemoryDatabase } from '../../test/mongo.js';
import { setTestMailer, type MailMessage } from '../../lib/auth-mailer.js';
import { setTestAuthRateStore } from '../../middleware/auth-rate-limit.js';
import {
  activeKeyVersion,
  emailHmac,
  encrypt,
  newToken,
  purposeTokenHmac,
} from '../../lib/auth-crypto.js';
import {
  Department,
  Invitation,
  Leave,
  Membership,
  Role,
  Team,
} from './models.js';
import { User, Session } from '../auth/models.js';
import { tenantRoutePermissions } from './routes.js';

useInMemoryDatabase();
const messages: MailMessage[] = [];
const password = 'Strong testing password 34!';
async function account(email: string) {
  const agent = request.agent(app);
  let csrf = (await agent.get('/api/v1/auth/csrf')).body.data
    .csrfToken as string;
  const at = messages.length;
  expect(
    (
      await agent
        .post('/api/v1/auth/register')
        .set('X-CSRF-Token', csrf)
        .send({ email, displayName: email.split('@')[0], password })
    ).status,
  ).toBe(202);
  const token = new URL(messages[at]!.text.split(' ').at(-1)!).hash.replace(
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
  const user = await User.findOne({ displayName: email.split('@')[0] });
  return { agent, csrf, user: user! };
}
let owner: Awaited<ReturnType<typeof account>>;
let manager: Awaited<ReturnType<typeof account>>;
let inside: Awaited<ReturnType<typeof account>>;
let outside: Awaited<ReturnType<typeof account>>;
let organizationId: mongoose.Types.ObjectId;
let memberRole: mongoose.Types.ObjectId;
let managerMember: mongoose.Types.ObjectId;
let inMember: mongoose.Types.ObjectId;
let outMember: mongoose.Types.ObjectId;
let inDepartment: mongoose.Types.ObjectId;
let outDepartment: mongoose.Types.ObjectId;
let sequence = 0;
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
  owner = await account('matrix-s-owner@example.com');
  manager = await account('matrix-s-manager@example.com');
  inside = await account('matrix-s-inside@example.com');
  outside = await account('matrix-s-outside@example.com');
  const created = await owner.agent
    .post('/api/v1/organizations')
    .set('X-CSRF-Token', owner.csrf)
    .send({ name: 'Scope matrix', slug: 'scope-matrix' });
  expect(created.status).toBe(201);
  organizationId = new mongoose.Types.ObjectId(
    created.body.data.organization.id,
  );
  expect(
    (
      await owner.agent
        .post('/api/v1/organizations/switch')
        .set('X-CSRF-Token', owner.csrf)
        .send({ organizationId: String(organizationId) })
    ).status,
  ).toBe(200);
  const roles = await Role.find({ organizationId });
  memberRole = roles.find((role) => role.builtInKey === 'Member')!._id;
  const managerRole = roles.find((role) => role.builtInKey === 'Manager')!._id;
  const memberships = await Membership.insertMany(
    [manager, inside, outside].map((person, index) => ({
      organizationId,
      userId: person.user._id,
      roleId: index === 0 ? managerRole : memberRole,
      status: 'active' as const,
      joinedAt: new Date(),
      isOwner: false,
    })),
  );
  managerMember = memberships[0]!._id;
  inMember = memberships[1]!._id;
  outMember = memberships[2]!._id;
  for (const person of [manager, inside, outside])
    await Session.updateOne(
      { userId: person.user._id },
      { $set: { activeOrganizationId: organizationId } },
    );
  const departments = await Department.create([
    {
      organizationId,
      name: 'In scope',
      nameCanonical: 'in scope',
      managerId: managerMember,
      deletedAt: null,
    },
    {
      organizationId,
      name: 'Out of scope',
      nameCanonical: 'out of scope',
      managerId: null,
      deletedAt: null,
    },
  ]);
  inDepartment = departments[0]!._id;
  outDepartment = departments[1]!._id;
  await Membership.updateOne(
    { _id: managerMember },
    { $set: { departmentId: inDepartment } },
  );
  await Membership.updateOne(
    { _id: inMember },
    { $set: { departmentId: inDepartment } },
  );
  await Membership.updateOne(
    { _id: outMember },
    { $set: { departmentId: outDepartment } },
  );
});

type Fixture = {
  method: 'get' | 'post' | 'patch' | 'delete';
  path: string;
  outPath: string;
  body?: object;
  inId?: string;
  outId?: string;
};
async function fixture(key: string): Promise<Fixture> {
  const label = String(++sequence);
  for (const memberId of [inMember, outMember])
    await Membership.updateOne(
      { _id: memberId },
      {
        $set: {
          status: key.includes('/reactivate') ? 'deactivated' : 'active',
          roleId: memberRole,
        },
      },
    );
  const teams = await Team.create([
    {
      organizationId,
      departmentId: inDepartment,
      name: `In ${label}`,
      nameCanonical: `in ${label}`,
      leadId: null,
      memberIds: [inMember],
      deletedAt: null,
    },
    {
      organizationId,
      departmentId: outDepartment,
      name: `Out ${label}`,
      nameCanonical: `out ${label}`,
      leadId: null,
      memberIds: [outMember],
      deletedAt: null,
    },
  ]);
  const inTeam = teams[0]!._id,
    outTeam = teams[1]!._id;
  const leaves = await Leave.create([
    {
      organizationId,
      userId: inside.user._id,
      startDate: '2027-04-01',
      endDate: '2027-04-01',
      timezone: 'Asia/Kolkata',
      status: 'pending',
    },
    {
      organizationId,
      userId: outside.user._id,
      startDate: '2027-04-02',
      endDate: '2027-04-02',
      timezone: 'Asia/Kolkata',
      status: 'pending',
    },
  ]);
  const invitations = [];
  for (const [index, departmentId] of [inDepartment, outDepartment].entries()) {
    const email = `matrix-invite-${label}-${index}@example.com`,
      raw = newToken();
    invitations.push(
      await Invitation.create({
        organizationId,
        inviterId: owner.user._id,
        emailLookupHmac: emailHmac(email),
        emailEncrypted: encrypt('invitation-email', email),
        roleId: memberRole,
        departmentId,
        tokenPrefix: raw.slice(0, 16),
        tokenHmac: purposeTokenHmac(raw, 'invitation'),
        keyVersion: activeKeyVersion(),
        state: 'pending',
        expiresAt: new Date(Date.now() + 86400000),
        lastSentAt: new Date(Date.now() - 120000),
        resendDay: '2020-01-01',
        resendCount: 0,
        deliveryStatus: 'sent',
      }),
    );
  }
  const [verb, route] = key.split(' ') as [string, string];
  const method = verb.toLowerCase() as Fixture['method'];
  const path = `/api/v1${route.replace(':memberId', String(inMember)).replace(':departmentId', String(inDepartment)).replace(':teamId', String(inTeam)).replace(':invitationId', String(invitations[0]!._id)).replace(':leaveId', String(leaves[0]!._id))}`;
  const outPath = `/api/v1${route.replace(':memberId', String(outMember)).replace(':departmentId', String(outDepartment)).replace(':teamId', String(outTeam)).replace(':invitationId', String(invitations[1]!._id)).replace(':leaveId', String(leaves[1]!._id))}`;
  const body =
    route === '/invitations'
      ? {
          email: `new-${label}@example.com`,
          roleId: String(memberRole),
          departmentId: String(inDepartment),
        }
      : route.endsWith('/role')
        ? { roleId: String(memberRole) }
        : route === '/teams'
          ? { departmentId: String(inDepartment), name: `Created ${label}` }
          : route.includes('/teams/') && method === 'patch'
            ? { name: `Updated ${label}` }
            : route.includes('/departments/') && method === 'patch'
              ? { name: `Updated department ${label}` }
              : route.endsWith('/members')
                ? { memberId: String(inMember) }
                : {};
  const [inId, outId] =
    route === '/invitations'
      ? [String(invitations[0]!._id), String(invitations[1]!._id)]
      : route === '/leave/pending'
        ? [String(leaves[0]!._id), String(leaves[1]!._id)]
        : [String(inMember), String(outMember)];
  return { method, path, outPath, body, inId, outId };
}
const yOnly = new Set([
  'POST /departments',
  'DELETE /departments/:departmentId',
  'PATCH /memberships/:memberId/department',
]);
const listRoutes = new Set([
  'GET /memberships/scoped',
  'GET /invitations',
  'GET /leave/pending',
]);
const actionable = new Set([
  'GET /memberships/:memberId',
  'PATCH /memberships/:memberId/role',
  'POST /memberships/:memberId/deactivate',
  'POST /memberships/:memberId/reactivate',
  'POST /invitations',
  'POST /invitations/:invitationId/resend',
  'POST /invitations/:invitationId/revoke',
  'PATCH /departments/:departmentId',
  'POST /teams',
  'PATCH /teams/:teamId',
  'DELETE /teams/:teamId',
  'POST /teams/:teamId/members',
  'DELETE /teams/:teamId/members/:memberId',
  'POST /leave/:leaveId/approve',
  'POST /leave/:leaveId/reject',
]);
describe('S-scope route matrix', () => {
  it('has an in-scope, out-of-scope, and Y-scope fixture classification for every Manager S route', () => {
    const routes = Object.entries(tenantRoutePermissions)
      .filter(
        ([, permission]) =>
          builtInGrants('Manager')[permission as PermissionKey] === 'S',
      )
      .map(([route]) => route);
    expect(routes.sort()).toEqual(
      [...yOnly, ...listRoutes, ...actionable].sort(),
    );
  });
  it('checks every actionable S route against in-scope, out-of-scope, and Y callers', async () => {
    for (const key of actionable) {
      const item = await fixture(key);
      const inReply = await manager.agent[item.method](item.path)
        .set('X-CSRF-Token', manager.csrf)
        .send(item.body ?? {});
      expect(
        inReply.status,
        `${key}: in scope ${JSON.stringify(inReply.body)}`,
      ).toBeGreaterThanOrEqual(200);
      expect(
        inReply.status,
        `${key}: in scope ${JSON.stringify(inReply.body)}`,
      ).toBeLessThan(300);
      const outReply = await manager.agent[item.method](item.outPath)
        .set('X-CSRF-Token', manager.csrf)
        .send(
          key === 'POST /invitations'
            ? {
                ...item.body,
                departmentId: String(outDepartment),
                email: `outside-${sequence}@example.com`,
              }
            : key === 'POST /teams'
              ? {
                  ...item.body,
                  departmentId: String(outDepartment),
                  name: `Out created ${sequence}`,
                }
              : key === 'POST /teams/:teamId/members'
                ? { memberId: String(outMember) }
                : (item.body ?? {}),
        );
      expect(
        outReply.status,
        `${key}: out of scope ${JSON.stringify(outReply.body)}`,
      ).toBe(404);
      const ownerReply = await owner.agent[item.method](item.outPath)
        .set('X-CSRF-Token', owner.csrf)
        .send(
          key === 'POST /invitations'
            ? {
                ...item.body,
                departmentId: String(outDepartment),
                email: `owner-${sequence}@example.com`,
              }
            : key === 'POST /teams'
              ? {
                  ...item.body,
                  departmentId: String(outDepartment),
                  name: `Owner created ${sequence}`,
                }
              : key === 'PATCH /departments/:departmentId'
                ? { name: `Owner department ${sequence}` }
                : key === 'POST /teams/:teamId/members'
                  ? { memberId: String(outMember) }
                  : (item.body ?? {}),
        );
      expect(
        ownerReply.status,
        `${key}: Y scope ${JSON.stringify(ownerReply.body)}`,
      ).toBeGreaterThanOrEqual(200);
      expect(
        ownerReply.status,
        `${key}: Y scope ${JSON.stringify(ownerReply.body)}`,
      ).toBeLessThan(300);
    }
  }, 30000);
  it('checks scoped lists contain only assigned resources while Y lists include all', async () => {
    for (const key of listRoutes) {
      const item = await fixture(key);
      const inReply = await manager.agent.get(item.path);
      const ownerReply = await owner.agent.get(item.path);
      expect(inReply.status, `${key}: S list`).toBe(200);
      expect(ownerReply.status, `${key}: Y list`).toBe(200);
      const inItems = JSON.stringify(inReply.body.data.items),
        allItems = JSON.stringify(ownerReply.body.data.items);
      expect(inItems).toContain(item.inId!);
      expect(inItems).not.toContain(item.outId!);
      expect(allItems).toContain(item.outId!);
    }
  }, 30000);
  it('keeps department creation, deletion, and member reassignment Y-only despite an S manage grant', async () => {
    const created = await manager.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', manager.csrf)
      .send({ name: 'Denied S create' });
    expect(created.status).toBe(403);
    const ownerCreated = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Y-only department' });
    expect(ownerCreated.status).toBe(201);
    const id = ownerCreated.body.data.department.id as string;
    expect(
      (
        await manager.agent
          .delete(`/api/v1/departments/${id}`)
          .set('X-CSRF-Token', manager.csrf)
      ).status,
    ).toBe(403);
    expect(
      (
        await owner.agent
          .delete(`/api/v1/departments/${id}`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(200);
    expect(
      (
        await manager.agent
          .patch(`/api/v1/memberships/${outMember}/department`)
          .set('X-CSRF-Token', manager.csrf)
          .send({ departmentId: null })
      ).status,
    ).toBe(403);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/memberships/${outMember}/department`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ departmentId: null })
      ).status,
    ).toBe(200);
  });
});

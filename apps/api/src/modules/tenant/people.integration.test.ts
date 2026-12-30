import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../../app.js';
import { useInMemoryDatabase } from '../../test/mongo.js';
import { setTestMailer, type MailMessage } from '../../lib/auth-mailer.js';
import { hmac } from '../../lib/auth-crypto.js';
import { logger } from '../../lib/logger.js';
import { connectToDatabase } from '../../lib/db.js';
import { setTestAuthRateStore } from '../../middleware/auth-rate-limit.js';
import {
  AuthAudit,
  AuthNotification,
  AuthToken,
  RefreshToken,
  Session,
  User,
} from '../auth/models.js';
import {
  Invitation,
  LookupRoute,
  Membership,
  Organization,
  OwnershipTransfer,
  Role,
  TenantAudit,
  Department,
  Team,
  MemberProfile,
  Leave,
} from './models.js';
import { listMembers } from './people-repository.js';
import { scopedMemberFilter } from './scope-repository.js';

useInMemoryDatabase();
const messages: MailMessage[] = [];
const counts = new Map<string, number>();
const password = 'Strong testing password 34!';
beforeEach(() => {
  process.env.WEB_PUBLIC_URL = 'http://localhost:3000';
  messages.length = 0;
  counts.clear();
  setTestMailer({
    async send(message) {
      messages.push(message);
    },
  });
  setTestAuthRateStore({
    async incr(key) {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return count;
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
});

describe('Phase 4b-2 scoped people', () => {
  it('paginates overlapping led teams in ID order without widening to the department', async () => {
    const owner = await account('scoped-page-owner@example.com');
    const organizationId = new mongoose.Types.ObjectId(
      await organization(owner, 'scoped-page'),
    );
    const role = await Role.findOne({ organizationId, builtInKey: 'Member' });
    const department = await Department.create({
      organizationId,
      name: 'Scoped page',
      nameCanonical: 'scoped page',
      managerId: null,
      deletedAt: null,
    });
    const lead = await Membership.create({
      organizationId,
      userId: new mongoose.Types.ObjectId(),
      roleId: role!._id,
      status: 'active',
      joinedAt: new Date(),
      departmentId: department._id,
    });
    const members = await Membership.insertMany(
      Array.from({ length: 130 }, () => ({
        organizationId,
        userId: new mongoose.Types.ObjectId(),
        roleId: role!._id,
        status: 'active',
        joinedAt: new Date(),
        departmentId: department._id,
      })),
    );
    await Team.insertMany([
      {
        organizationId,
        departmentId: department._id,
        name: 'First',
        nameCanonical: 'first',
        leadId: lead._id,
        memberIds: members.slice(0, 75).map((row) => row._id),
        deletedAt: null,
      },
      {
        organizationId,
        departmentId: department._id,
        name: 'Second',
        nameCanonical: 'second',
        leadId: lead._id,
        memberIds: members.slice(50, 120).map((row) => row._id),
        deletedAt: null,
      },
    ]);
    const scope = await scopedMemberFilter(organizationId, lead._id);
    const first = await listMembers(organizationId, undefined, 50, {}, scope);
    const second = await listMembers(
      organizationId,
      new mongoose.Types.ObjectId(first.nextCursor!),
      50,
      {},
      scope,
    );
    const third = await listMembers(
      organizationId,
      new mongoose.Types.ObjectId(second.nextCursor!),
      50,
      {},
      scope,
    );
    const ids = [...first.page, ...second.page, ...third.page].map((row) =>
      String(row._id),
    );
    expect([first.page.length, second.page.length, third.page.length]).toEqual([
      50, 50, 20,
    ]);
    expect(ids).toEqual(members.slice(0, 120).map((row) => String(row._id)));
    expect(new Set(ids).size).toBe(120);
    expect(third.nextCursor).toBeNull();
  });
  it('fails closed and audits the 200-team boundary', async () => {
    const owner = await account('cap-team-owner@example.com');
    const org = await organization(owner, 'cap-teams');
    const department = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Capacity' });
    const departmentId = department.body.data.department.id as string;
    await Team.insertMany(
      Array.from({ length: 199 }, (_, index) => ({
        organizationId: org,
        departmentId,
        name: `Seed ${index}`,
        nameCanonical: `seed ${index}`,
        deletedAt: null,
      })),
    );
    const create = (name: string) =>
      owner.agent
        .post('/api/v1/teams')
        .set('X-CSRF-Token', owner.csrf)
        .send({ departmentId, name });
    expect((await create('Team 200')).status).toBe(201);
    const exceeded = await create('Team 201');
    expect(exceeded.status).toBe(409);
    expect(exceeded.body.error.code).toBe('TEAM_LIMIT');
    expect(
      await Team.countDocuments({ organizationId: org, deletedAt: null }),
    ).toBe(200);
    expect(
      await TenantAudit.countDocuments({
        organizationId: org,
        event: 'team.limit_reached',
        outcome: 'denied',
      }),
    ).toBe(1);
  });

  it('fails closed and audits the 500-member team boundary', async () => {
    const owner = await account('cap-members-owner@example.com');
    const org = await organization(owner, 'cap-members');
    const department = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Capacity' });
    const departmentId = department.body.data.department.id as string;
    const role = await Role.findOne({
      organizationId: org,
      builtInKey: 'Member',
    });
    const seeded = await Membership.insertMany(
      Array.from({ length: 501 }, () => ({
        organizationId: org,
        userId: new mongoose.Types.ObjectId(),
        roleId: role!._id,
        status: 'active',
        joinedAt: new Date(),
        departmentId,
      })),
    );
    const team = await Team.create({
      organizationId: org,
      departmentId,
      name: 'Capacity',
      nameCanonical: 'capacity',
      memberIds: seeded.slice(0, 499).map((member) => member._id),
      deletedAt: null,
    });
    const add = (memberId: mongoose.Types.ObjectId) =>
      owner.agent
        .post(`/api/v1/teams/${team._id}/members`)
        .set('X-CSRF-Token', owner.csrf)
        .send({ memberId: String(memberId) });
    expect((await add(seeded[499]!._id)).status).toBe(200);
    const exceeded = await add(seeded[500]!._id);
    expect(exceeded.status).toBe(409);
    expect(exceeded.body.error.code).toBe('TEAM_MEMBER_LIMIT');
    expect((await Team.findById(team._id))!.memberIds).toHaveLength(500);
    expect(
      await TenantAudit.countDocuments({
        organizationId: org,
        event: 'team.member_limit_reached',
        outcome: 'denied',
      }),
    ).toBe(1);
  });

  it('rejects and audits invitation acceptance into a full team', async () => {
    const owner = await account('cap-invite-owner@example.com');
    const org = await organization(owner, 'cap-invite');
    const recipient = await account('cap-invite-recipient@example.com');
    const department = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Capacity' });
    const departmentId = department.body.data.department.id as string;
    const role = await Role.findOne({
      organizationId: org,
      builtInKey: 'Member',
    });
    const seeded = await Membership.insertMany(
      Array.from({ length: 500 }, () => ({
        organizationId: org,
        userId: new mongoose.Types.ObjectId(),
        roleId: role!._id,
        status: 'active',
        joinedAt: new Date(),
        departmentId,
      })),
    );
    const team = await Team.create({
      organizationId: org,
      departmentId,
      name: 'Full team',
      nameCanonical: 'full team',
      deletedAt: null,
      memberIds: seeded.map((member) => member._id),
    });
    const invitation = await owner.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', owner.csrf)
      .send({
        email: recipient.email,
        roleId: String(role!._id),
        teamId: String(team._id),
      });
    expect(invitation.status).toBe(202);
    const token = new URL(
      messages.at(-1)!.text.split(' ').at(-1)!,
    ).hash.replace('#token=', '');
    const accepted = await recipient.agent
      .post('/api/v1/invitations/accept')
      .set('X-CSRF-Token', recipient.csrf)
      .send({ token });
    expect(accepted.status).toBe(409);
    expect(accepted.body.error.code).toBe('TEAM_MEMBER_LIMIT');
    expect(
      await TenantAudit.countDocuments({
        organizationId: org,
        event: 'team.member_limit_reached',
        outcome: 'denied',
      }),
    ).toBe(1);
  });

  it('fails closed and audits the 100-assignment boundary', async () => {
    const owner = await account('cap-assignment-owner@example.com');
    const org = await organization(owner, 'cap-assignments');
    const manager = await account('cap-assignment-manager@example.com');
    const joined = await join(owner, manager);
    const role = await Role.findOne({
      organizationId: org,
      builtInKey: 'Manager',
    });
    await Membership.updateOne(
      { _id: joined.membership._id },
      { $set: { roleId: role!._id } },
    );
    const records = Array.from({ length: 101 }, (_, index) => ({
      organizationId: org,
      name: `Department ${index}`,
      nameCanonical: `department ${index}`,
      managerId: joined.membership._id,
      deletedAt: null,
    }));
    await Department.insertMany(records.slice(0, 100));
    expect((await manager.agent.get('/api/v1/memberships/scoped')).status).toBe(
      200,
    );
    await Department.create(records[100]!);
    const exceeded = await manager.agent.get('/api/v1/memberships/scoped');
    expect(exceeded.status).toBe(409);
    expect(exceeded.body.error.code).toBe('SCOPE_ASSIGNMENT_LIMIT');
    expect(
      await TenantAudit.countDocuments({
        organizationId: org,
        event: 'scope.assignment_limit_reached',
        outcome: 'denied',
      }),
    ).toBe(1);
  });

  it('fails closed and audits the 5000-resolved-member boundary', async () => {
    const owner = await account('cap-scope-owner@example.com');
    const org = await organization(owner, 'cap-scope');
    const manager = await account('cap-scope-manager@example.com');
    const joined = await join(owner, manager);
    const role = await Role.findOne({
      organizationId: org,
      builtInKey: 'Manager',
    });
    await Membership.updateOne(
      { _id: joined.membership._id },
      { $set: { roleId: role!._id } },
    );
    const department = await Department.create({
      organizationId: org,
      name: 'Capacity',
      nameCanonical: 'capacity',
      managerId: joined.membership._id,
      deletedAt: null,
    });
    await Membership.updateOne(
      { _id: joined.membership._id },
      { $set: { departmentId: department._id } },
    );
    const memberRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Member',
    });
    const batch = Array.from({ length: 5000 }, () => ({
      organizationId: org,
      userId: new mongoose.Types.ObjectId(),
      roleId: memberRole!._id,
      status: 'active' as const,
      joinedAt: new Date(),
      departmentId: department._id,
    }));
    await Membership.insertMany(batch.slice(0, 4999));
    expect((await manager.agent.get('/api/v1/memberships/scoped')).status).toBe(
      200,
    );
    await Membership.create(batch[4999]!);
    const exceeded = await manager.agent.get('/api/v1/memberships/scoped');
    expect(exceeded.status).toBe(409);
    expect(exceeded.body.error.code).toBe('SCOPE_LIST_LIMIT');
    expect(
      await TenantAudit.countDocuments({
        organizationId: org,
        event: 'scope.member_limit_reached',
        outcome: 'denied',
      }),
    ).toBe(1);
  }, 30000);

  it('rejects wrong-department team assignments and clears moved leads and deleted departments', async () => {
    const owner = await account('invariant-owner@example.com');
    const org = await organization(owner, 'invariant-org');
    const leader = await account('invariant-leader@example.com');
    const worker = await account('invariant-worker@example.com');
    const outsider = await account('invariant-outsider@example.com');
    const lead = await join(owner, leader),
      member = await join(owner, worker),
      other = await join(owner, outsider);
    const createDepartment = async (name: string) =>
      (
        await owner.agent
          .post('/api/v1/departments')
          .set('X-CSRF-Token', owner.csrf)
          .send({ name })
      ).body.data.department.id as string;
    const first = await createDepartment('First department');
    const second = await createDepartment('Second department');
    const move = (
      memberId: mongoose.Types.ObjectId,
      departmentId: string | null,
    ) =>
      owner.agent
        .patch(`/api/v1/memberships/${memberId}/department`)
        .set('X-CSRF-Token', owner.csrf)
        .send({ departmentId });
    expect((await move(lead.membership._id, first)).status).toBe(200);
    expect((await move(member.membership._id, first)).status).toBe(200);
    expect((await move(other.membership._id, second)).status).toBe(200);
    const created = await owner.agent
      .post('/api/v1/teams')
      .set('X-CSRF-Token', owner.csrf)
      .send({
        departmentId: first,
        name: 'First team',
        leadId: String(lead.membership._id),
      });
    expect(created.status).toBe(201);
    const teamId = created.body.data.team.id as string;
    expect(
      (
        await owner.agent
          .post(`/api/v1/teams/${teamId}/members`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ memberId: String(other.membership._id) })
      ).status,
    ).toBe(404);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/teams/${teamId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ leadId: String(other.membership._id) })
      ).status,
    ).toBe(404);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/teams/${teamId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ departmentId: second })
      ).status,
    ).toBe(400);
    expect((await move(lead.membership._id, second)).status).toBe(200);
    const updated = await Team.findById(teamId);
    expect(updated!.leadId).toBeNull();
    expect(updated!.memberIds.map(String)).not.toContain(
      String(lead.membership._id),
    );
    expect(
      (
        await owner.agent
          .delete(`/api/v1/departments/${first}`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(409);
    expect(
      (
        await owner.agent
          .delete(`/api/v1/teams/${teamId}`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(200);
    expect(
      (
        await owner.agent
          .delete(`/api/v1/departments/${first}`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(200);
    expect(
      (await Membership.findById(member.membership._id))!.departmentId,
    ).toBeNull();
    expect(
      await TenantAudit.countDocuments({
        organizationId: org,
        event: 'membership.department_cleared',
        subjectId: member.membership._id,
      }),
    ).toBe(1);
  });

  it('uses global timezone fallback, snapshots local leave dates, and excludes leave data from audits and directory', async () => {
    const owner = await account('timezone-owner@example.com');
    const org = await organization(owner, 'timezone-org');
    const worker = await account('timezone-worker@example.com');
    const joined = await join(owner, worker);
    const timezone =
      new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
    await User.updateOne(
      { _id: joined.membership.userId },
      { $set: { timezone } },
    );
    const fallback = await worker.agent.get('/api/v1/profiles/me');
    expect(fallback.body.data.profile.timezone).toBe(timezone);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const part = (type: string) =>
      parts.find((item) => item.type === type)!.value;
    const localToday = `${part('year')}-${part('month')}-${part('day')}`;
    const addDays = (date: string, days: number) =>
      new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000)
        .toISOString()
        .slice(0, 10);
    expect(localToday).not.toBe(new Date().toISOString().slice(0, 10));
    const tomorrow = addDays(localToday, 1);
    const dayAfter = addDays(localToday, 2);
    const create = (startDate: string, endDate: string, reason?: string) =>
      worker.agent
        .post('/api/v1/leave')
        .set('X-CSRF-Token', worker.csrf)
        .send({ startDate, endDate, ...(reason ? { reason } : {}) });
    expect(
      (await create(addDays(localToday, -1), addDays(localToday, -1))).status,
    ).toBe(400);
    expect((await create(localToday, tomorrow, 'private reason')).status).toBe(
      400,
    );
    const created = await create(localToday, tomorrow);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const leave = await Leave.findById(created.body.data.leave.id);
    expect(leave!.timezone).toBe(timezone);
    expect(leave!.startDate).toBe(localToday);
    expect(leave!.endDate).toBe(tomorrow);
    expect((await create(tomorrow, dayAfter)).status).toBe(409);
    const audit = await TenantAudit.findOne({
      organizationId: org,
      event: 'leave.requested',
    }).lean();
    expect(JSON.stringify(audit)).not.toContain(localToday);
    expect(JSON.stringify(audit)).not.toContain(timezone);
    expect(JSON.stringify(audit)).not.toContain('private reason');
    const directory = await owner.agent.get('/api/v1/memberships');
    expect(JSON.stringify(directory.body)).not.toMatch(/leave|private reason/);
    expect(JSON.stringify(directory.body)).not.toContain(localToday);
    expect(JSON.stringify(directory.body)).not.toContain(timezone);
  });
  it('limits a Team Lead to members of led teams even inside the same department', async () => {
    const owner = await account('lead-owner@example.com');
    const org = await organization(owner, 'lead-scope');
    const leader = await account('lead-person@example.com');
    const worker = await account('lead-worker@example.com');
    const sibling = await account('lead-sibling@example.com');
    const leaderJoin = await join(owner, leader),
      workerJoin = await join(owner, worker),
      siblingJoin = await join(owner, sibling);
    const dept = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Engineering' });
    const departmentId = dept.body.data.department.id as string;
    for (const memberId of [
      leaderJoin.membership._id,
      workerJoin.membership._id,
      siblingJoin.membership._id,
    ])
      expect(
        (
          await owner.agent
            .patch(`/api/v1/memberships/${memberId}/department`)
            .set('X-CSRF-Token', owner.csrf)
            .send({ departmentId })
        ).status,
      ).toBe(200);
    const team = await owner.agent
      .post('/api/v1/teams')
      .set('X-CSRF-Token', owner.csrf)
      .send({
        departmentId,
        name: 'Delivery',
        leadId: String(leaderJoin.membership._id),
      });
    expect(team.status).toBe(201);
    const teamId = team.body.data.team.id as string;
    expect(
      (
        await owner.agent
          .post(`/api/v1/teams/${teamId}/members`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ memberId: String(workerJoin.membership._id) })
      ).status,
    ).toBe(200);
    const leadRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Team Lead',
    });
    await Membership.updateOne(
      { _id: leaderJoin.membership._id },
      { $set: { roleId: leadRole!._id } },
    );
    const directory = await leader.agent.get('/api/v1/memberships');
    expect(directory.status).toBe(200);
    expect(directory.body.data.items).toHaveLength(4);
    expect(
      directory.body.data.items.every(
        (item: object) =>
          Object.keys(item).sort().join(',') === 'avatar,id,name',
      ),
    ).toBe(true);
    const visible = await leader.agent.get(
      `/api/v1/memberships/${workerJoin.membership._id}`,
    );
    expect(visible.status).toBe(200);
    expect(visible.body.data.member.email).toBeUndefined();
    expect(
      (
        await leader.agent.get(
          `/api/v1/memberships/${siblingJoin.membership._id}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await leader.agent
          .delete(
            `/api/v1/teams/${teamId}/members/${workerJoin.membership._id}`,
          )
          .set('X-CSRF-Token', leader.csrf)
      ).status,
    ).toBe(200);
    expect(
      (
        await leader.agent.get(
          `/api/v1/memberships/${workerJoin.membership._id}`,
        )
      ).status,
    ).toBe(404);
  });
  it('rechecks leave approval scope when an approver is demoted concurrently', async () => {
    const owner = await account('race-leave-owner@example.com');
    const org = await organization(owner, 'race-leave');
    const manager = await account('race-leave-manager@example.com');
    const worker = await account('race-leave-worker@example.com');
    const managerJoin = await join(owner, manager),
      workerJoin = await join(owner, worker);
    const dept = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Race Leave' });
    const departmentId = dept.body.data.department.id as string;
    for (const memberId of [
      managerJoin.membership._id,
      workerJoin.membership._id,
    ])
      expect(
        (
          await owner.agent
            .patch(`/api/v1/memberships/${memberId}/department`)
            .set('X-CSRF-Token', owner.csrf)
            .send({ departmentId })
        ).status,
      ).toBe(200);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/departments/${departmentId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ managerId: String(managerJoin.membership._id) })
      ).status,
    ).toBe(200);
    const managerRole = await Role.findOne({
        organizationId: org,
        builtInKey: 'Manager',
      }),
      memberRole = await Role.findOne({
        organizationId: org,
        builtInKey: 'Member',
      });
    await Membership.updateOne(
      { _id: managerJoin.membership._id },
      { $set: { roleId: managerRole!._id } },
    );
    for (let iteration = 0; iteration < 20; iteration++) {
      counts.clear();
      const start = new Date(Date.now() + (40 + iteration) * 86400000)
        .toISOString()
        .slice(0, 10);
      const created = await worker.agent
        .post('/api/v1/leave')
        .set('X-CSRF-Token', worker.csrf)
        .send({ startDate: start, endDate: start });
      expect(created.status).toBe(201);
      const leaveId = created.body.data.leave.id as string;
      const [approve, demote] = await Promise.all([
        manager.agent
          .post(`/api/v1/leave/${leaveId}/approve`)
          .set('X-CSRF-Token', manager.csrf)
          .send({}),
        owner.agent
          .patch(`/api/v1/memberships/${managerJoin.membership._id}/role`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ roleId: String(memberRole!._id) }),
      ]);
      expect([200, 403, 404, 409]).toContain(approve.status);
      expect([200, 409]).toContain(demote.status);
      const actor = await Membership.findById(managerJoin.membership._id),
        leave = await Leave.findById(leaveId);
      expect(leave!.status).toBe(
        approve.status === 200 ? 'approved' : 'pending',
      );
      expect(actor!.roleId.equals(memberRole!._id)).toBe(demote.status === 200);
      expect((await manager.agent.get('/api/v1/leave/pending')).status).toBe(
        demote.status === 200 ? 403 : 200,
      );
      await Membership.updateOne(
        { _id: managerJoin.membership._id },
        { $set: { roleId: managerRole!._id } },
      );
    }
  }, 90000);
  it('keeps assignments valid when manager assignment races deactivation and a move races department deletion', async () => {
    const owner = await account('race-structure-owner@example.com');
    const org = await organization(owner, 'race-structure');
    const target = await account('race-structure-target@example.com');
    const joined = await join(owner, target);
    const first = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'First' });
    const firstId = first.body.data.department.id as string;
    expect(
      (
        await owner.agent
          .patch(`/api/v1/memberships/${joined.membership._id}/department`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ departmentId: firstId })
      ).status,
    ).toBe(200);
    for (let iteration = 0; iteration < 20; iteration++) {
      counts.clear();
      const [assign, deactivate] = await Promise.all([
        owner.agent
          .patch(`/api/v1/departments/${firstId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ managerId: String(joined.membership._id) }),
        owner.agent
          .post(`/api/v1/memberships/${joined.membership._id}/deactivate`)
          .set('X-CSRF-Token', owner.csrf)
          .send({}),
      ]);
      expect([200, 409, 404]).toContain(assign.status);
      expect([200, 409, 404]).toContain(deactivate.status);
      const member = await Membership.findById(joined.membership._id);
      const department = await Department.findById(firstId);
      expect(
        member!.status === 'active' || department!.managerId === null,
      ).toBe(true);
      await Membership.updateOne(
        { _id: joined.membership._id },
        { $set: { status: 'active', departmentId: firstId } },
      );
      await Department.updateOne(
        { _id: firstId },
        { $set: { managerId: null } },
      );
      counts.clear();
      const second = await owner.agent
        .post('/api/v1/departments')
        .set('X-CSRF-Token', owner.csrf)
        .send({ name: `Second ${iteration}` });
      expect(second.status).toBe(201);
      const secondId = second.body.data.department.id as string;
      const [move, deleted] = await Promise.all([
        owner.agent
          .patch(`/api/v1/memberships/${joined.membership._id}/department`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ departmentId: secondId }),
        owner.agent
          .delete(`/api/v1/departments/${secondId}`)
          .set('X-CSRF-Token', owner.csrf),
      ]);
      expect([200, 409, 404]).toContain(move.status);
      expect([200, 409, 404]).toContain(deleted.status);
      const moved = await Membership.findById(joined.membership._id);
      const destination = await Department.findById(secondId);
      expect(
        !destination!.deletedAt || String(moved!.departmentId) !== secondId,
      ).toBe(true);
      expect(
        await Membership.countDocuments({
          organizationId: org,
          userId: moved!.userId,
        }),
      ).toBe(1);
      await Membership.updateOne(
        { _id: joined.membership._id },
        { $set: { departmentId: firstId } },
      );
    }
  }, 90000);
  it('accepts a managed S-scope invitation but gives a generic response after its department is deleted', async () => {
    const owner = await account('invite-scope-owner@example.com');
    const org = await organization(owner, 'invite-scope-org');
    const manager = await account('invite-scope-manager@example.com');
    const invited = await account('invite-scope-target@example.com');
    const joined = await join(owner, manager);
    const created = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Managed' });
    const departmentId = created.body.data.department.id as string;
    const other = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Other' });
    const otherId = other.body.data.department.id as string;
    expect(
      (
        await owner.agent
          .patch(`/api/v1/memberships/${joined.membership._id}/department`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ departmentId })
      ).status,
    ).toBe(200);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/departments/${departmentId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ managerId: String(joined.membership._id) })
      ).status,
    ).toBe(200);
    const managerRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Manager',
    });
    const memberRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Member',
    });
    await Membership.updateOne(
      { _id: joined.membership._id },
      { $set: { roleId: managerRole!._id } },
    );
    const base = { email: invited.email, roleId: String(memberRole!._id) };
    expect(
      (
        await manager.agent
          .post('/api/v1/invitations')
          .set('X-CSRF-Token', manager.csrf)
          .send(base)
      ).status,
    ).toBe(404);
    expect(
      (
        await manager.agent
          .post('/api/v1/invitations')
          .set('X-CSRF-Token', manager.csrf)
          .send({ ...base, departmentId: otherId })
      ).status,
    ).toBe(404);
    counts.clear(); // The scope assertions above deliberately consume the per-user invite limit.
    const response = await manager.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', manager.csrf)
      .send({ ...base, departmentId });
    expect(response.status, JSON.stringify(response.body)).toBe(202);
    const token = new URL(
      messages.at(-1)!.text.split(' ').at(-1)!,
    ).hash.replace('#token=', '');
    const accepted = await invited.agent
      .post('/api/v1/invitations/accept')
      .set('X-CSRF-Token', invited.csrf)
      .send({ token });
    expect(accepted.status).toBe(202);
    const invitedUser = await User.findOne({
      displayName: 'invite-scope-target',
    });
    expect(
      String(
        (await Membership.findOne({
          organizationId: org,
          userId: invitedUser!._id,
        }))!.departmentId,
      ),
    ).toBe(departmentId);
    const future = await account('invite-scope-future@example.com');
    const pending = await manager.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', manager.csrf)
      .send({ ...base, email: future.email, departmentId });
    expect(pending.status).toBe(202);
    const pendingToken = new URL(
      messages.at(-1)!.text.split(' ').at(-1)!,
    ).hash.replace('#token=', '');
    const team = await manager.agent
      .post('/api/v1/teams')
      .set('X-CSRF-Token', manager.csrf)
      .send({ departmentId, name: 'Invited Team' });
    expect(team.status).toBe(201);
    const teamId = team.body.data.team.id as string;
    const teamInvitee = await account('invite-scope-team@example.com');
    const teamAccepted = await account(
      'invite-scope-team-accepted@example.com',
    );
    const teamAcceptedInvitation = await manager.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', manager.csrf)
      .send({ ...base, email: teamAccepted.email, teamId });
    expect(teamAcceptedInvitation.status).toBe(202);
    const teamAcceptedToken = new URL(
      messages.at(-1)!.text.split(' ').at(-1)!,
    ).hash.replace('#token=', '');
    expect(
      (
        await teamAccepted.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', teamAccepted.csrf)
          .send({ token: teamAcceptedToken })
      ).status,
    ).toBe(202);
    const acceptedUser = await User.findOne({
      displayName: 'invite-scope-team-accepted',
    });
    const acceptedMembership = await Membership.findOne({
      organizationId: org,
      userId: acceptedUser!._id,
    });
    expect((await Team.findById(teamId))!.memberIds.map(String)).toContain(
      String(acceptedMembership!._id),
    );
    const teamInvitation = await manager.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', manager.csrf)
      .send({ ...base, email: teamInvitee.email, teamId });
    expect(teamInvitation.status).toBe(202);
    const teamToken = new URL(
      messages.at(-1)!.text.split(' ').at(-1)!,
    ).hash.replace('#token=', '');
    expect(
      (
        await manager.agent
          .delete(`/api/v1/teams/${teamId}`)
          .set('X-CSRF-Token', manager.csrf)
      ).status,
    ).toBe(200);
    expect(
      (
        await teamInvitee.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', teamInvitee.csrf)
          .send({ token: teamToken })
      ).status,
    ).toBe(202);
    const teamUser = await User.findOne({ displayName: 'invite-scope-team' });
    expect(
      await Membership.countDocuments({
        organizationId: org,
        userId: teamUser!._id,
      }),
    ).toBe(0);
    expect(
      (
        await owner.agent
          .delete(`/api/v1/departments/${departmentId}`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(200);
    const invalid = await future.agent
      .post('/api/v1/invitations/accept')
      .set('X-CSRF-Token', future.csrf)
      .send({ token: pendingToken });
    expect(invalid.status).toBe(202);
    const futureUser = await User.findOne({
      displayName: 'invite-scope-future',
    });
    expect(
      await Membership.countDocuments({
        organizationId: org,
        userId: futureUser!._id,
      }),
    ).toBe(0);
  });
  it('intersects Manager scope with assignments, keeps directory minimal, and removes scope after demotion', async () => {
    const owner = await account('scope-owner@example.com');
    const org = await organization(owner, 'scope-org');
    const manager = await account('scope-manager@example.com');
    const worker = await account('scope-worker@example.com');
    const outside = await account('scope-outside@example.com');
    const joinedManager = await join(owner, manager);
    const joinedWorker = await join(owner, worker);
    const joinedOutside = await join(owner, outside);
    const created = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Operations' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const departmentId = created.body.data.department.id as string;
    for (const memberId of [
      joinedManager.membership._id,
      joinedWorker.membership._id,
    ]) {
      const reply = await owner.agent
        .patch(`/api/v1/memberships/${memberId}/department`)
        .set('X-CSRF-Token', owner.csrf)
        .send({ departmentId });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    }
    expect(
      (
        await owner.agent
          .patch(`/api/v1/departments/${departmentId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ managerId: String(joinedManager.membership._id) })
      ).status,
    ).toBe(200);
    const managerRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Manager',
    });
    const memberRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Member',
    });
    const scopedBefore = await manager.agent.get('/api/v1/memberships/scoped');
    expect(scopedBefore.status).toBe(403);
    await Membership.updateOne(
      { _id: joinedManager.membership._id },
      { $set: { roleId: managerRole!._id } },
    );
    const directory = await manager.agent.get('/api/v1/memberships');
    expect(directory.status).toBe(200);
    expect(directory.body.data.items).toHaveLength(4);
    expect(
      directory.body.data.items.every(
        (item: { email?: string; role?: string }) => !item.email && !item.role,
      ),
    ).toBe(true);
    const scoped = await manager.agent.get('/api/v1/memberships/scoped');
    expect(scoped.status, JSON.stringify(scoped.body)).toBe(200);
    expect(
      scoped.body.data.items.every(
        (item: { email?: string }) => item.email === undefined,
      ),
    ).toBe(true);
    expect(
      scoped.body.data.items.map((item: { id: string }) => item.id),
    ).toContain(String(joinedWorker.membership._id));
    expect(
      scoped.body.data.items.map((item: { id: string }) => item.id),
    ).not.toContain(String(joinedOutside.membership._id));
    expect(
      (
        await manager.agent.get(
          `/api/v1/memberships/${joinedOutside.membership._id}`,
        )
      ).status,
    ).toBe(404);
    const outsideDay = new Date(Date.now() + 35 * 86400000)
      .toISOString()
      .slice(0, 10);
    const outsideLeave = await outside.agent
      .post('/api/v1/leave')
      .set('X-CSRF-Token', outside.csrf)
      .send({ startDate: outsideDay, endDate: outsideDay });
    expect(outsideLeave.status).toBe(201);
    const outsideLeaveId = outsideLeave.body.data.leave.id as string;
    expect(
      (await manager.agent.get('/api/v1/leave/pending')).body.data.items.map(
        (item: { id: string }) => item.id,
      ),
    ).not.toContain(outsideLeaveId);
    expect(
      (
        await manager.agent
          .post(`/api/v1/leave/${outsideLeaveId}/approve`)
          .set('X-CSRF-Token', manager.csrf)
      ).status,
    ).toBe(404);
    expect(
      (
        await owner.agent
          .post(`/api/v1/leave/${outsideLeaveId}/approve`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(200);
    await Membership.updateOne(
      { _id: joinedManager.membership._id },
      { $set: { roleId: memberRole!._id } },
    );
    expect((await manager.agent.get('/api/v1/memberships/scoped')).status).toBe(
      403,
    );
    expect(
      (
        await manager.agent.get(
          `/api/v1/memberships/${joinedWorker.membership._id}`,
        )
      ).status,
    ).toBe(403);
  });

  it('enforces department, team and leave invariants through API mutations', async () => {
    const owner = await account('leave-owner@example.com');
    const org = await organization(owner, 'leave-org');
    const manager = await account('leave-manager@example.com');
    const worker = await account('leave-worker@example.com');
    const managerJoin = await join(owner, manager);
    const workerJoin = await join(owner, worker);
    const deptReply = await owner.agent
      .post('/api/v1/departments')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Delivery' });
    expect(deptReply.status).toBe(201);
    const departmentId = deptReply.body.data.department.id as string;
    for (const memberId of [
      managerJoin.membership._id,
      workerJoin.membership._id,
    ])
      expect(
        (
          await owner.agent
            .patch(`/api/v1/memberships/${memberId}/department`)
            .set('X-CSRF-Token', owner.csrf)
            .send({ departmentId })
        ).status,
      ).toBe(200);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/departments/${departmentId}`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ managerId: String(managerJoin.membership._id) })
      ).status,
    ).toBe(200);
    const managerRole = await Role.findOne({
      organizationId: org,
      builtInKey: 'Manager',
    });
    await Membership.updateOne(
      { _id: managerJoin.membership._id },
      { $set: { roleId: managerRole!._id } },
    );
    const teamReply = await manager.agent
      .post('/api/v1/teams')
      .set('X-CSRF-Token', manager.csrf)
      .send({ departmentId, name: 'Delivery Team' });
    expect(teamReply.status, JSON.stringify(teamReply.body)).toBe(201);
    const teamId = teamReply.body.data.team.id as string;
    expect(
      (
        await manager.agent
          .post(`/api/v1/teams/${teamId}/members`)
          .set('X-CSRF-Token', manager.csrf)
          .send({ memberId: String(workerJoin.membership._id) })
      ).status,
    ).toBe(200);
    expect(
      (
        await owner.agent
          .delete(`/api/v1/departments/${departmentId}`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(409);
    expect(
      (await worker.agent.get('/api/v1/profiles/me')).body.data.profile
        .timezone,
    ).toBe('Asia/Kolkata');
    const invalidProfile = await worker.agent
      .patch('/api/v1/profiles/me')
      .set('X-CSRF-Token', worker.csrf)
      .send({ timezone: 'Invalid/Zone' });
    expect(invalidProfile.status).toBe(400);
    expect(
      (
        await worker.agent
          .patch('/api/v1/profiles/me')
          .set('X-CSRF-Token', worker.csrf)
          .send({
            workingHours: [
              { weekday: 1, startMinute: 540, endMinute: 720 },
              { weekday: 1, startMinute: 700, endMinute: 900 },
            ],
          })
      ).status,
    ).toBe(400);
    const profile = await worker.agent
      .patch('/api/v1/profiles/me')
      .set('X-CSRF-Token', worker.csrf)
      .send({
        timezone: 'Asia/Kolkata',
        workingHours: [{ weekday: 1, startMinute: 540, endMinute: 1020 }],
      });
    expect(profile.status, JSON.stringify(profile.body)).toBe(200);
    const start = new Date(Date.now() + 30 * 86400000)
      .toISOString()
      .slice(0, 10);
    const end = new Date(Date.now() + 31 * 86400000).toISOString().slice(0, 10);
    const leaveReply = await worker.agent
      .post('/api/v1/leave')
      .set('X-CSRF-Token', worker.csrf)
      .send({ startDate: start, endDate: end });
    expect(leaveReply.status, JSON.stringify(leaveReply.body)).toBe(201);
    const leaveId = leaveReply.body.data.leave.id as string;
    expect(
      (
        await worker.agent
          .post('/api/v1/leave')
          .set('X-CSRF-Token', worker.csrf)
          .send({ startDate: start, endDate: end })
      ).status,
    ).toBe(409);
    const pending = await manager.agent.get('/api/v1/leave/pending');
    expect(pending.status).toBe(200);
    expect(
      pending.body.data.items.map((item: { id: string }) => item.id),
    ).toContain(leaveId);
    expect(
      (
        await worker.agent
          .post(`/api/v1/leave/${leaveId}/approve`)
          .set('X-CSRF-Token', worker.csrf)
      ).status,
    ).toBe(403);
    const decisions = await Promise.all([
      manager.agent
        .post(`/api/v1/leave/${leaveId}/approve`)
        .set('X-CSRF-Token', manager.csrf),
      manager.agent
        .post(`/api/v1/leave/${leaveId}/reject`)
        .set('X-CSRF-Token', manager.csrf),
    ]);
    expect(decisions.filter((reply) => reply.status === 200)).toHaveLength(1);
    expect(decisions.filter((reply) => reply.status === 409)).toHaveLength(1);
    const later = new Date(Date.now() + 45 * 86400000)
      .toISOString()
      .slice(0, 10);
    const another = await worker.agent
      .post('/api/v1/leave')
      .set('X-CSRF-Token', worker.csrf)
      .send({ startDate: later, endDate: later });
    expect(another.status).toBe(201);
    const anotherId = another.body.data.leave.id as string;
    expect(
      (
        await owner.agent
          .post(`/api/v1/leave/${anotherId}/approve`)
          .set('X-CSRF-Token', owner.csrf)
      ).status,
    ).toBe(200);
    expect(
      (
        await worker.agent
          .post(`/api/v1/leave/${anotherId}/cancel`)
          .set('X-CSRF-Token', worker.csrf)
      ).status,
    ).toBe(200);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.WEB_PUBLIC_URL;
  setTestMailer(undefined);
  setTestAuthRateStore(undefined);
  if (mongoose.connection.readyState === 1)
    await Promise.all([
      Invitation.deleteMany({}),
      LookupRoute.deleteMany({}),
      OwnershipTransfer.deleteMany({}),
      Membership.deleteMany({}),
      Organization.deleteMany({}),
      Role.deleteMany({}),
      TenantAudit.deleteMany({}),
      Department.deleteMany({}),
      Team.deleteMany({}),
      MemberProfile.deleteMany({}),
      Leave.deleteMany({}),
      User.deleteMany({}),
      Session.deleteMany({}),
      RefreshToken.deleteMany({}),
      AuthToken.deleteMany({}),
      AuthAudit.deleteMany({}),
      AuthNotification.deleteMany({}),
    ]);
});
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
        .send({ email, password, displayName: email.split('@')[0] })
    ).status,
  ).toBe(202);
  const token = new URLSearchParams(
    new URL(messages[start]!.text.split(' ').at(-1)!).hash.slice(1),
  ).get('token');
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
async function organization(
  owner: Awaited<ReturnType<typeof account>>,
  slug: string,
) {
  const created = await owner.agent
    .post('/api/v1/organizations')
    .set('X-CSRF-Token', owner.csrf)
    .send({ name: slug, slug });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const organizationId = created.body.data.organization.id as string;
  expect(
    (
      await owner.agent
        .post('/api/v1/organizations/switch')
        .set('X-CSRF-Token', owner.csrf)
        .send({ organizationId })
    ).status,
  ).toBe(200);
  return organizationId;
}
async function invite(
  owner: Awaited<ReturnType<typeof account>>,
  email: string,
) {
  const roles = await owner.agent.get('/api/v1/roles');
  const roleId = roles.body.data.items.find(
    (row: { name: string }) => row.name === 'Member',
  ).id as string;
  const reply = await owner.agent
    .post('/api/v1/invitations')
    .set('X-CSRF-Token', owner.csrf)
    .send({ email, roleId });
  expect(reply.status, JSON.stringify(reply.body)).toBe(202);
  const link = messages.at(-1)!.text.split(' ').at(-1)!;
  const token = new URL(link).hash.replace('#token=', '');
  return { id: reply.body.data.invitationId as string, token, roleId };
}
async function join(
  owner: Awaited<ReturnType<typeof account>>,
  member: Awaited<ReturnType<typeof account>>,
) {
  const invitation = await invite(owner, member.email);
  const accepted = await member.agent
    .post('/api/v1/invitations/accept')
    .set('X-CSRF-Token', member.csrf)
    .send({ token: invitation.token });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(202);
  const user = await User.findOne({
    emailLookupHmac: (await User.findOne({
      displayName: member.email.split('@')[0],
    }))!.emailLookupHmac,
  });
  const membership = await Membership.findOne({ userId: user!._id });
  return { ...invitation, membership: membership! };
}

describe('Phase 4b-1 people', () => {
  it('creates the new partial indexes and uses them in explain plans', async () => {
    await connectToDatabase();
    await Promise.all([
      Membership.init(),
      Invitation.init(),
      LookupRoute.init(),
      OwnershipTransfer.init(),
      Session.init(),
    ]);
    const specs = [
      {
        collection: 'memberships',
        key: { organizationId: 1 },
        partial: { isOwner: true },
        filter: {
          organizationId: new mongoose.Types.ObjectId(),
          isOwner: true,
        },
      },
      {
        collection: 'invitations',
        key: { organizationId: 1, emailLookupHmac: 1 },
        partial: { state: 'pending' },
        filter: {
          organizationId: new mongoose.Types.ObjectId(),
          emailLookupHmac: 'probe',
          state: 'pending',
        },
      },
      {
        collection: 'lookupRoutes',
        key: { kind: 1, tokenPrefix: 1 },
        partial: { state: 'active' },
        filter: { kind: 'invitation', tokenPrefix: 'probe', state: 'active' },
      },
      {
        collection: 'ownershipTransfers',
        key: { organizationId: 1 },
        partial: { state: 'pending' },
        filter: {
          organizationId: new mongoose.Types.ObjectId(),
          state: 'pending',
        },
      },
    ] as const;
    for (const spec of specs) {
      const collection = mongoose.connection.db!.collection(spec.collection);
      const indexes = await collection.indexes();
      const index = indexes.find(
        (item) =>
          item.unique &&
          JSON.stringify(item.key) === JSON.stringify(spec.key) &&
          JSON.stringify(item.partialFilterExpression) ===
            JSON.stringify(spec.partial),
      );
      expect(index, spec.collection).toBeDefined();
      const plan = await collection
        .find(spec.filter)
        .hint(index!.name!)
        .limit(1)
        .explain('executionStats');
      expect(
        JSON.stringify(plan.queryPlanner.winningPlan),
        spec.collection,
      ).toContain('IXSCAN');
    }
  });
  it('enforces one Owner and exposes only directory fields to a Member', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const invitation = await invite(owner, member.email);
    expect(new URL(messages.at(-1)!.text.split(' ').at(-1)!).search).toBe('');
    const accepted = await member.agent
      .post('/api/v1/invitations/accept')
      .set('X-CSRF-Token', member.csrf)
      .send({ token: invitation.token });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(202);
    const rows = await member.agent.get('/api/v1/memberships');
    expect(rows.status).toBe(200);
    expect(rows.body.data.items).toHaveLength(2);
    expect(rows.body.data.items[0].email).toBeUndefined();
    const ownerRows = await owner.agent.get('/api/v1/memberships');
    expect(ownerRows.body.data.items[0].email).toBeUndefined();
    expect(
      await Membership.countDocuments({ organizationId, isOwner: true }),
    ).toBe(1);
    await expect(
      Membership.create({
        organizationId,
        userId: new mongoose.Types.ObjectId(),
        roleId: new mongoose.Types.ObjectId(),
        status: 'active',
        joinedAt: new Date(),
        isOwner: true,
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });
  it('accepts once, rejects wrong email and expiry without leaking token state', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const wrong = await account('wrong@example.com');
    const invitation = await invite(owner, member.email);
    const route = '/api/v1/invitations/accept';
    for (const token of ['', 'not-a-token', 'x'.repeat(128)]) {
      const invalid = await member.agent
        .post(route)
        .set('X-CSRF-Token', member.csrf)
        .send({ token });
      expect(invalid.status, token).toBe(202);
      expect(invalid.body.data).toEqual({ accepted: true });
    }
    expect(
      (
        await wrong.agent
          .post(route)
          .set('X-CSRF-Token', wrong.csrf)
          .send({ token: invitation.token })
      ).body.data,
    ).toEqual({ accepted: true });
    const accepted = await member.agent
      .post(route)
      .set('X-CSRF-Token', member.csrf)
      .send({ token: invitation.token });
    expect(accepted.body.data, JSON.stringify(accepted.body)).toEqual({
      accepted: true,
    });
    expect(
      (
        await member.agent
          .post(route)
          .set('X-CSRF-Token', member.csrf)
          .send({ token: invitation.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await LookupRoute.countDocuments({ state: 'active' })).toBe(0);
    expect(await Membership.countDocuments({ status: 'active' })).toBe(2);
    const other = await invite(owner, 'another@example.com');
    await Invitation.updateOne(
      { _id: other.id },
      { $set: { expiresAt: new Date(Date.now() - 1) } },
    );
    const newAccount = await account('another@example.com');
    expect(
      (
        await newAccount.agent
          .post(route)
          .set('X-CSRF-Token', newAccount.csrf)
          .send({ token: other.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await Membership.countDocuments({ status: 'active' })).toBe(2);
    expect(
      await LookupRoute.countDocuments({ targetId: other.id, state: 'active' }),
    ).toBe(0);
  });
  it('lets an invited person register, verify, then accept', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const invitation = await invite(owner, 'new@example.com');
    const newMember = await account('new@example.com');
    const response = await newMember.agent
      .post('/api/v1/invitations/accept')
      .set('X-CSRF-Token', newMember.csrf)
      .send({ token: invitation.token });
    expect(response.status).toBe(202);
    expect(
      (await newMember.agent.get('/api/v1/organizations/current')).status,
    ).toBe(200);
    expect(
      await Membership.countDocuments({ organizationId, status: 'active' }),
    ).toBe(2);
  });
  it('rejects Owner changes, self deactivation and self leave', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const ownerMembership = await Membership.findOne({
      organizationId,
      isOwner: true,
    });
    expect(
      (
        await owner.agent
          .post(`/api/v1/memberships/${ownerMembership!._id}/deactivate`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await owner.agent
          .post('/api/v1/memberships/me/leave')
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await owner.agent
          .patch(`/api/v1/memberships/${ownerMembership!._id}/role`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ roleId: ownerMembership!.roleId.toString() })
      ).status,
    ).toBe(403);
    expect(
      await TenantAudit.countDocuments({ event: 'membership.change_denied' }),
    ).toBe(3);
  });
  it('deactivates and reactivates a member and clears selected sessions', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    expect(
      (await member.agent.get('/api/v1/organizations/current')).status,
    ).toBe(200);
    const changed = await owner.agent
      .post(`/api/v1/memberships/${joined.membership._id}/deactivate`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(
      await Session.countDocuments({
        userId: joined.membership.userId,
        activeOrganizationId: organizationId,
      }),
    ).toBe(0);
    expect(
      (await member.agent.get('/api/v1/organizations/current')).status,
    ).toBe(404);
    expect(
      (
        await owner.agent
          .post(`/api/v1/memberships/${joined.membership._id}/reactivate`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await member.agent
          .post('/api/v1/organizations/switch')
          .set('X-CSRF-Token', member.csrf)
          .send({ organizationId })
      ).status,
    ).toBe(200);
    expect(
      (
        await member.agent
          .post('/api/v1/memberships/me/leave')
          .set('X-CSRF-Token', member.csrf)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (await member.agent.get('/api/v1/organizations/current')).status,
    ).toBe(404);
    expect(
      await TenantAudit.countDocuments({ event: 'membership.deactivated' }),
    ).toBe(1);
  });
  it('changes a subordinate role and blocks escalation and concurrent edits', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    const roles = await Role.find({ organizationId });
    const admin = roles.find((role) => role.builtInKey === 'Admin')!;
    const ownerRole = roles.find((role) => role.builtInKey === 'Owner')!;
    const route = `/api/v1/memberships/${joined.membership._id}/role`;
    expect(
      (
        await owner.agent
          .patch(route)
          .set('X-CSRF-Token', owner.csrf)
          .send({ roleId: ownerRole._id.toString() })
      ).status,
    ).toBe(403);
    const results = await Promise.all(
      [1, 2].map(() =>
        owner.agent
          .patch(route)
          .set('X-CSRF-Token', owner.csrf)
          .send({ roleId: admin._id.toString() }),
      ),
    );
    expect(results.every((result) => [200, 409].includes(result.status))).toBe(
      true,
    );
    expect(
      (
        await member.agent
          .patch(route)
          .set('X-CSRF-Token', member.csrf)
          .send({ roleId: ownerRole._id.toString() })
      ).status,
    ).toBe(403);
    expect(
      await TenantAudit.countDocuments({ event: 'membership.change_denied' }),
    ).toBeGreaterThan(0);
  });
  it('transfers ownership with both passwords and blocks transfer versus deactivation', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    const started = await owner.agent
      .post('/api/v1/ownership-transfers')
      .set('X-CSRF-Token', owner.csrf)
      .send({ memberId: joined.membership._id.toString(), password });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const transferId = started.body.data.id as string;
    expect(
      (
        await owner.agent
          .post('/api/v1/ownership-transfers')
          .set('X-CSRF-Token', owner.csrf)
          .send({ memberId: joined.membership._id.toString(), password })
      ).status,
    ).toBe(409);
    const accept = await member.agent
      .post(`/api/v1/ownership-transfers/${transferId}/accept`)
      .set('X-CSRF-Token', member.csrf)
      .send({ password });
    expect(accept.status, JSON.stringify(accept.body)).toBe(200);
    expect(
      (await Organization.findById(organizationId))!.ownerId.toString(),
    ).toBe(joined.membership.userId.toString());
    expect(
      await Membership.countDocuments({ organizationId, isOwner: true }),
    ).toBe(1);
    expect(
      (await Membership.findOne({
        organizationId,
        userId: joined.membership.userId,
      }))!.isOwner,
    ).toBe(true);
    expect(
      (await Membership.collection.findOne({
        organizationId: new mongoose.Types.ObjectId(organizationId),
        userId: {
          $ne: new mongoose.Types.ObjectId(String(joined.membership.userId)),
        },
      }))!.isOwner,
    ).toBe(false);
    const formerOwner = await Membership.findOne({
      organizationId,
      userId: (await User.findOne({ displayName: 'owner' }))!._id,
    });
    const adminRole = await Role.findOne({
      organizationId,
      builtInKey: 'Admin',
    });
    expect(String(formerOwner!.roleId)).toBe(String(adminRole!._id));
    expect(
      await AuthNotification.countDocuments({ template: 'ownership-transfer' }),
    ).toBe(2);
  });
  it('keeps one Owner when transfer races target deactivation or two demotions run', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    const ownerMembership = await Membership.findOne({
      organizationId,
      isOwner: true,
    });
    const admin = await Role.findOne({ organizationId, builtInKey: 'Admin' });
    const demotions = await Promise.all(
      [1, 2].map(() =>
        owner.agent
          .patch(`/api/v1/memberships/${ownerMembership!._id}/role`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ roleId: admin!._id.toString() }),
      ),
    );
    expect(demotions.map((result) => result.status)).toEqual([403, 403]);
    const started = await owner.agent
      .post('/api/v1/ownership-transfers')
      .set('X-CSRF-Token', owner.csrf)
      .send({ memberId: joined.membership._id.toString(), password });
    expect(started.status).toBe(201);
    const [transfer, deactivate] = await Promise.all([
      member.agent
        .post(`/api/v1/ownership-transfers/${started.body.data.id}/accept`)
        .set('X-CSRF-Token', member.csrf)
        .send({ password }),
      owner.agent
        .post(`/api/v1/memberships/${joined.membership._id}/deactivate`)
        .set('X-CSRF-Token', owner.csrf)
        .send({}),
    ]);
    expect(
      [transfer.status, deactivate.status].filter((status) => status === 200),
    ).toHaveLength(1);
    expect(
      await Membership.countDocuments({
        organizationId,
        isOwner: true,
        status: 'active',
      }),
    ).toBe(1);
    const finalOwner = await Membership.findOne({
      organizationId,
      isOwner: true,
    });
    expect(String((await Organization.findById(organizationId))!.ownerId)).toBe(
      String(finalOwner!.userId),
    );
  });
  it('allows only one of two concurrent valid ownership transfer initiations', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const first = await account('first@example.com');
    const second = await account('second@example.com');
    const firstMember = await join(owner, first);
    const secondMember = await join(owner, second);
    const results = await Promise.all(
      [firstMember, secondMember].map((member) =>
        owner.agent
          .post('/api/v1/ownership-transfers')
          .set('X-CSRF-Token', owner.csrf)
          .send({ memberId: String(member.membership._id), password }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(
      await OwnershipTransfer.countDocuments({
        organizationId,
        state: 'pending',
      }),
    ).toBe(1);
  });
  it('requires recent MFA step-up from both transfer parties when enabled', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    const ownerMember = await Membership.findOne({
      organizationId,
      isOwner: true,
    });
    await User.collection.updateMany(
      {
        _id: { $in: [ownerMember!.userId, joined.membership.userId] },
      },
      { $set: { mfaEnabledAt: new Date() } },
    );
    const create = () =>
      owner.agent
        .post('/api/v1/ownership-transfers')
        .set('X-CSRF-Token', owner.csrf)
        .send({ memberId: joined.membership._id.toString(), password });
    expect((await create()).status).toBe(403);
    await Session.updateMany(
      { userId: ownerMember!.userId },
      { $set: { mfaVerifiedAt: new Date() } },
    );
    const started = await create();
    expect(started.status).toBe(201);
    const route = `/api/v1/ownership-transfers/${started.body.data.id}/accept`;
    expect(
      (
        await member.agent
          .post(route)
          .set('X-CSRF-Token', member.csrf)
          .send({ password })
      ).status,
    ).toBe(403);
    await Session.updateMany(
      { userId: joined.membership.userId },
      { $set: { mfaVerifiedAt: new Date() } },
    );
    expect(
      (
        await member.agent
          .post(route)
          .set('X-CSRF-Token', member.csrf)
          .send({ password })
      ).status,
    ).toBe(200);
  });
  it('revokes invitation tokens and blocks acceptance after inviter loses authority', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const first = await invite(owner, member.email);
    expect(
      (
        await owner.agent
          .post(`/api/v1/invitations/${first.id}/revoke`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(202);
    expect(
      (
        await member.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', member.csrf)
          .send({ token: first.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await Membership.countDocuments({ organizationId })).toBe(1);
    const second = await invite(owner, member.email);
    const ownerMember = await Membership.findOne({
      organizationId,
      isOwner: true,
    });
    const lowRole = await Role.findOne({
      organizationId,
      builtInKey: 'Member',
    });
    await Membership.updateOne(
      { _id: ownerMember!._id },
      { $set: { roleId: lowRole!._id, isOwner: false } },
    );
    expect(
      (
        await member.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', member.csrf)
          .send({ token: second.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await Membership.countDocuments({ organizationId })).toBe(1);
  });
  it('blocks acceptance after inviter deactivation and after the target role rises above the inviter', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const first = await invite(owner, member.email);
    const ownerMember = await Membership.findOne({
      organizationId,
      isOwner: true,
    });
    await Membership.updateOne(
      { _id: ownerMember!._id },
      { $set: { status: 'deactivated' } },
    );
    expect(
      (
        await member.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', member.csrf)
          .send({ token: first.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await Membership.countDocuments({ organizationId })).toBe(1);
    await Membership.updateOne(
      { _id: ownerMember!._id },
      { $set: { status: 'active' } },
    );
    const second = await invite(owner, 'other@example.com');
    const other = await account('other@example.com');
    await Role.updateOne({ _id: second.roleId }, { $set: { rank: 600 } });
    expect(
      (
        await other.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', other.csrf)
          .send({ token: second.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await Membership.countDocuments({ organizationId })).toBe(1);
  });
  it('supports transfer cancellation, decline and 48-hour expiry', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    const start = async () =>
      owner.agent
        .post('/api/v1/ownership-transfers')
        .set('X-CSRF-Token', owner.csrf)
        .send({ memberId: joined.membership._id.toString(), password });
    const cancelled = await start();
    expect(cancelled.status).toBe(201);
    expect(
      (
        await owner.agent
          .post(`/api/v1/ownership-transfers/${cancelled.body.data.id}/cancel`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(200);
    const declined = await start();
    expect(declined.status).toBe(201);
    expect(
      (
        await member.agent
          .post(`/api/v1/ownership-transfers/${declined.body.data.id}/decline`)
          .set('X-CSRF-Token', member.csrf)
          .send({})
      ).status,
    ).toBe(200);
    const expired = await start();
    expect(expired.status).toBe(201);
    await OwnershipTransfer.updateOne(
      { _id: expired.body.data.id },
      { $set: { expiresAt: new Date(Date.now() - 1) } },
    );
    expect(
      (
        await member.agent
          .post(`/api/v1/ownership-transfers/${expired.body.data.id}/accept`)
          .set('X-CSRF-Token', member.csrf)
          .send({ password })
      ).status,
    ).toBe(404);
    expect((await start()).status).toBe(201);
  });
  it('enforces invitation resend cooldown, pending uniqueness and existing membership conflicts', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const first = await invite(owner, member.email);
    expect(
      (
        await owner.agent
          .post(`/api/v1/invitations/${first.id}/resend`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(429);
    const pending = await owner.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: member.email, roleId: first.roleId });
    expect(pending.status).toBe(409);
    await Invitation.updateOne(
      { _id: first.id },
      { $set: { lastSentAt: new Date(Date.now() - 61000) } },
    );
    const resent = await owner.agent
      .post(`/api/v1/invitations/${first.id}/resend`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(resent.status, JSON.stringify(resent.body)).toBe(202);
    const newer = new URL(
      messages.at(-1)!.text.split(' ').at(-1)!,
    ).hash.replace('#token=', '');
    expect(newer).not.toBe(first.token);
    expect(
      (
        await member.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', member.csrf)
          .send({ token: first.token })
      ).body.data,
    ).toEqual({ accepted: true });
    expect(await Membership.countDocuments({ organizationId })).toBe(1);
    expect(
      (
        await member.agent
          .post('/api/v1/invitations/accept')
          .set('X-CSRF-Token', member.csrf)
          .send({ token: newer })
      ).status,
    ).toBe(202);
    expect(
      (
        await owner.agent
          .post('/api/v1/invitations')
          .set('X-CSRF-Token', owner.csrf)
          .send({ email: member.email, roleId: first.roleId })
      ).status,
    ).toBe(409);
    const membership = await Membership.findOne({
      organizationId,
      status: 'active',
      isOwner: false,
    });
    await Membership.updateOne(
      { _id: membership!._id },
      { $set: { status: 'deactivated' } },
    );
    expect(
      (
        await owner.agent
          .post('/api/v1/invitations')
          .set('X-CSRF-Token', owner.csrf)
          .send({ email: member.email, roleId: first.roleId })
      ).status,
    ).toBe(409);
  });
  it('limits each invitation to five resends per day', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const first = await invite(owner, 'new@example.com');
    const route = `/api/v1/invitations/${first.id}/resend`;
    for (let index = 0; index < 5; index++) {
      await Invitation.updateOne(
        { _id: first.id },
        { $set: { lastSentAt: new Date(Date.now() - 61000) } },
      );
      expect(
        (await owner.agent.post(route).set('X-CSRF-Token', owner.csrf).send({}))
          .status,
      ).toBe(202);
    }
    for (const key of counts.keys())
      if (key.startsWith('auth:user:')) counts.delete(key);
    await Invitation.updateOne(
      { _id: first.id },
      { $set: { lastSentAt: new Date(Date.now() - 61000) } },
    );
    expect(
      (await owner.agent.post(route).set('X-CSRF-Token', owner.csrf).send({}))
        .status,
    ).toBe(429);
  });
  it('expires a pending invitation before allowing a fresh invitation to the same email', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const old = await invite(owner, 'new@example.com');
    await Invitation.updateOne(
      { _id: old.id },
      { $set: { expiresAt: new Date(Date.now() - 1) } },
    );
    const fresh = await owner.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'new@example.com', roleId: old.roleId });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(202);
    expect(await Invitation.countDocuments({ state: 'pending' })).toBe(1);
    expect(
      await LookupRoute.countDocuments({ targetId: old.id, state: 'active' }),
    ).toBe(0);
    expect(
      await TenantAudit.countDocuments({ event: 'invitation.expired' }),
    ).toBe(1);
  });
  it('enforces a lower daily invitation cap for new organizations', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const roles = await owner.agent.get('/api/v1/roles');
    const roleId = roles.body.data.items.find(
      (row: { name: string }) => row.name === 'Member',
    ).id as string;
    for (let i = 0; i < 5; i++)
      expect(
        (
          await owner.agent
            .post('/api/v1/invitations')
            .set('X-CSRF-Token', owner.csrf)
            .send({ email: `recipient${i}@example.com`, roleId })
        ).status,
      ).toBe(202);
    for (const key of counts.keys())
      if (key.startsWith('auth:user:')) counts.delete(key);
    expect(
      (
        await owner.agent
          .post('/api/v1/invitations')
          .set('X-CSRF-Token', owner.csrf)
          .send({ email: 'recipient5@example.com', roleId })
      ).status,
    ).toBe(429);
  });
  it('applies the recipient cap across organizations by HMAC', async () => {
    const firstOwner = await account('first@example.com');
    await organization(firstOwner, 'alpha');
    const secondOwner = await account('second@example.com');
    await organization(secondOwner, 'bravo');
    const recipient = 'target@example.com';
    counts.set(
      `auth:bucket:invitation-recipient-day:${hmac('rate-bucket', recipient)}`,
      10,
    );
    const role = await Role.findOne({
      builtInKey: 'Member',
      organizationId: (await Organization.findOne({ slug: 'bravo' }))!._id,
    });
    const response = await secondOwner.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', secondOwner.csrf)
      .send({ email: recipient, roleId: String(role!._id) });
    expect(response.status).toBe(429);
    expect(
      await Invitation.countDocuments({
        emailLookupHmac: hmac('email-lookup', recipient),
      }),
    ).toBe(0);
  });
  it('denies unknown, forbidden and cross-tenant member resources', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const other = await account('other@example.com');
    await organization(other, 'bravo');
    const otherMember = await Membership.findOne({
      userId: (await User.findOne({ displayName: 'other' }))!._id,
    });
    expect((await request(app).get('/api/v1/memberships')).status).toBe(401);
    expect(
      (await owner.agent.get(`/api/v1/memberships/${otherMember!._id}`)).status,
    ).toBe(404);
    expect(
      (
        await owner.agent
          .post(`/api/v1/memberships/${otherMember!._id}/deactivate`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(404);
  });
  it('requires a managed assignment for S-scoped invitations and hides directory email', async () => {
    const owner = await account('owner@example.com');
    const organizationId = await organization(owner, 'alpha');
    const manager = await account('manager@example.com');
    const joined = await join(owner, manager);
    const managerRole = await Role.findOne({
      organizationId,
      builtInKey: 'Manager',
    });
    await Membership.updateOne(
      { _id: joined.membership._id },
      { $set: { roleId: managerRole!._id } },
    );
    const directory = await manager.agent.get('/api/v1/memberships');
    expect(directory.status).toBe(200);
    expect(directory.body.data.items[0].email).toBeUndefined();
    const memberRole = await Role.findOne({
      organizationId,
      builtInKey: 'Member',
    });
    for (const body of [
      { email: 'new@example.com', roleId: String(memberRole!._id) },
      {
        email: 'new@example.com',
        roleId: String(memberRole!._id),
        departmentId: new mongoose.Types.ObjectId().toString(),
      },
    ]) {
      const response = await manager.agent
        .post('/api/v1/invitations')
        .set('X-CSRF-Token', manager.csrf)
        .send(body);
      expect(response.status).toBe(404);
    }
  });
  it('shows pending then sent delivery status to the inviter', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const roles = await owner.agent.get('/api/v1/roles');
    const roleId = roles.body.data.items.find(
      (row: { name: string }) => row.name === 'Member',
    ).id as string;
    let release: (() => void) | undefined;
    setTestMailer({
      async send() {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
    });
    const created = await owner.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'pending@example.com', roleId });
    expect(created.status).toBe(202);
    const pending = await owner.agent.get('/api/v1/invitations');
    expect(pending.body.data.items[0].deliveryStatus).toBe('pending');
    expect(pending.body.data.items[0].lastDeliveryAttemptAt).toBeNull();
    release!();
    await vi.waitFor(async () => {
      const sent = await owner.agent.get('/api/v1/invitations');
      expect(sent.body.data.items[0].deliveryStatus).toBe('sent');
      expect(sent.body.data.items[0].lastDeliveryAttemptAt).toBeTruthy();
    });
  });
  it('keeps the invitation response generic when background email delivery fails', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    setTestMailer({
      async send() {
        throw new Error('mailer offline');
      },
    });
    const roles = await owner.agent.get('/api/v1/roles');
    const roleId = roles.body.data.items.find(
      (row: { name: string }) => row.name === 'Member',
    ).id as string;
    const response = await owner.agent
      .post('/api/v1/invitations')
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'new@example.com', roleId });
    expect(response.status).toBe(202);
    expect(response.body.data.accepted).toBe(true);
    expect(await Invitation.countDocuments({ state: 'pending' })).toBe(1);
    await vi.waitFor(async () =>
      expect(
        await TenantAudit.countDocuments({
          event: 'invitation.delivery_failed',
        }),
      ).toBe(1),
    );
    const listing = await owner.agent.get('/api/v1/invitations');
    expect(listing.body.data.items[0].deliveryStatus).toBe('failed');
    expect(listing.body.data.items[0].lastDeliveryAttemptAt).toBeTruthy();
    const invitationId = listing.body.data.items[0].id as string;
    await Invitation.updateOne(
      { _id: invitationId },
      { $set: { lastSentAt: new Date(Date.now() - 61000) } },
    );
    setTestMailer({
      async send(message) {
        messages.push(message);
      },
    });
    const retry = await owner.agent
      .post(`/api/v1/invitations/${invitationId}/resend`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(retry.status).toBe(202);
    await vi.waitFor(async () => {
      const retried = await owner.agent.get('/api/v1/invitations');
      expect(retried.body.data.items[0].deliveryStatus).toBe('sent');
    });
  });
  it('keeps invitation tokens and recipient email out of audits, outbox and non-invitation email', async () => {
    const log = vi.spyOn(logger, 'info');
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const member = await account('member@example.com');
    const joined = await join(owner, member);
    const admin = await Role.findOne({ builtInKey: 'Admin' });
    expect(
      (
        await owner.agent
          .patch(`/api/v1/memberships/${joined.membership._id}/role`)
          .set('X-CSRF-Token', owner.csrf)
          .send({ roleId: String(admin!._id) })
      ).status,
    ).toBe(200);
    expect(
      (
        await owner.agent
          .post(`/api/v1/memberships/${joined.membership._id}/deactivate`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(200);
    const stored = JSON.stringify([
      await TenantAudit.find().lean(),
      await AuthNotification.find().lean(),
    ]);
    expect(stored).not.toContain(joined.token);
    expect(stored).not.toContain(member.email);
    expect(JSON.stringify(log.mock.calls)).not.toContain(joined.token);
    expect(JSON.stringify(log.mock.calls)).not.toContain(member.email);
    for (const message of messages.filter(
      (item) => item.subject !== 'Invitation to Kaaryasthan',
    )) {
      if (
        message.subject.includes('role changed') ||
        message.subject.includes('membership update')
      )
        expect(message.text).not.toContain(joined.token);
    }
  });
  it('returns 429 on every 4b-1 mutation when the per-user limit is reached', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    setTestAuthRateStore({
      async incr(key) {
        return key.startsWith('auth:user:') ? 6 : 1;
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
    const objectId = new mongoose.Types.ObjectId().toString();
    const routes = [
      {
        method: 'post',
        path: '/invitations',
        body: { email: 'new@example.com', roleId: objectId },
      },
      {
        method: 'post',
        path: '/invitations/accept',
        body: { token: 'a'.repeat(43) },
      },
      { method: 'post', path: `/invitations/${objectId}/resend`, body: {} },
      { method: 'post', path: `/invitations/${objectId}/revoke`, body: {} },
      {
        method: 'patch',
        path: `/memberships/${objectId}/role`,
        body: { roleId: objectId },
      },
      { method: 'post', path: `/memberships/${objectId}/deactivate`, body: {} },
      { method: 'post', path: `/memberships/${objectId}/reactivate`, body: {} },
      { method: 'post', path: '/memberships/me/leave', body: {} },
      {
        method: 'post',
        path: '/ownership-transfers',
        body: { memberId: objectId, password },
      },
      {
        method: 'post',
        path: `/ownership-transfers/${objectId}/accept`,
        body: { password },
      },
      {
        method: 'post',
        path: `/ownership-transfers/${objectId}/cancel`,
        body: {},
      },
      {
        method: 'post',
        path: `/ownership-transfers/${objectId}/decline`,
        body: {},
      },
    ] as const;
    expect(routes).toHaveLength(12);
    for (const route of routes) {
      const response = await owner.agent[route.method](`/api/v1${route.path}`)
        .set('X-CSRF-Token', owner.csrf)
        .send(route.body);
      expect(response.status, route.path).toBe(429);
    }
  });
  it('limits invitation acceptance by IP independently of the user limit', async () => {
    const user = await account('recipient@example.com');
    setTestAuthRateStore({
      async incr(key) {
        return key.startsWith('auth:bucket:invitation-accept-ip:') ? 21 : 1;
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
    const response = await user.agent
      .post('/api/v1/invitations/accept')
      .set('X-CSRF-Token', user.csrf)
      .send({ token: 'a'.repeat(43) });
    expect(response.status).toBe(429);
  });
  it('requires authentication on every 4b-1 endpoint', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    const routes = [
      ['get', '/memberships'],
      ['get', `/memberships/${id}`],
      ['patch', `/memberships/${id}/role`],
      ['post', `/memberships/${id}/deactivate`],
      ['post', `/memberships/${id}/reactivate`],
      ['post', '/memberships/me/leave'],
      ['get', '/invitations'],
      ['post', '/invitations'],
      ['post', '/invitations/accept'],
      ['post', `/invitations/${id}/resend`],
      ['post', `/invitations/${id}/revoke`],
      ['post', '/ownership-transfers'],
      ['post', `/ownership-transfers/${id}/accept`],
      ['post', `/ownership-transfers/${id}/cancel`],
      ['post', `/ownership-transfers/${id}/decline`],
    ] as const;
    expect(routes).toHaveLength(15);
    for (const [method, path] of routes) {
      const response = await request(app)[method](`/api/v1${path}`).send({});
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });
  it('returns 403 for forbidden member actions and 404 for other-tenant invitation and transfer IDs', async () => {
    const owner = await account('owner@example.com');
    await organization(owner, 'alpha');
    const member = await account('member@example.com');
    await join(owner, member);
    const other = await account('other@example.com');
    await organization(other, 'bravo');
    const otherInvite = await invite(other, 'fourth@example.com');
    const third = await account('third@example.com');
    const thirdMember = await join(other, third);
    const transfer = await other.agent
      .post('/api/v1/ownership-transfers')
      .set('X-CSRF-Token', other.csrf)
      .send({ memberId: thirdMember.membership._id.toString(), password });
    expect(transfer.status).toBe(201);
    const ownMembers = await owner.agent.get('/api/v1/memberships');
    expect(ownMembers.status).toBe(200);
    expect(
      ownMembers.body.data.items.some(
        (item: { id: string }) =>
          item.id === String(thirdMember.membership._id),
      ),
    ).toBe(false);
    const ownInvitations = await owner.agent.get('/api/v1/invitations');
    expect(ownInvitations.status).toBe(200);
    expect(
      ownInvitations.body.data.items.some(
        (item: { id: string }) => item.id === otherInvite.id,
      ),
    ).toBe(false);
    const crossTenant = [
      ['get', `/memberships/${thirdMember.membership._id}`, {}],
      [
        'patch',
        `/memberships/${thirdMember.membership._id}/role`,
        { roleId: thirdMember.roleId },
      ],
      ['post', `/memberships/${thirdMember.membership._id}/deactivate`, {}],
      ['post', `/memberships/${thirdMember.membership._id}/reactivate`, {}],
      ['post', `/invitations/${otherInvite.id}/resend`, {}],
      ['post', `/invitations/${otherInvite.id}/revoke`, {}],
      [
        'post',
        '/ownership-transfers',
        { memberId: String(thirdMember.membership._id), password },
      ],
      [
        'post',
        `/ownership-transfers/${transfer.body.data.id}/accept`,
        { password },
      ],
      ['post', `/ownership-transfers/${transfer.body.data.id}/cancel`, {}],
      ['post', `/ownership-transfers/${transfer.body.data.id}/decline`, {}],
    ] as const;
    for (const [method, path, body] of crossTenant) {
      const response = await owner.agent[method](`/api/v1${path}`)
        .set('X-CSRF-Token', owner.csrf)
        .send(body);
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    expect(
      (
        await owner.agent
          .post(`/api/v1/invitations/${otherInvite.id}/revoke`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(404);
    expect(
      (
        await owner.agent
          .post(`/api/v1/ownership-transfers/${transfer.body.data.id}/cancel`)
          .set('X-CSRF-Token', owner.csrf)
          .send({})
      ).status,
    ).toBe(404);
    const memberId = (await Membership.findOne({
      status: 'active',
      isOwner: false,
    }))!._id;
    const forbidden = [
      ['get', '/invitations', {}],
      [
        'post',
        '/invitations',
        {
          email: 'new@example.com',
          roleId: new mongoose.Types.ObjectId().toString(),
        },
      ],
      ['post', `/memberships/${memberId}/deactivate`, {}],
      [
        'post',
        '/ownership-transfers',
        { memberId: memberId.toString(), password },
      ],
    ] as const;
    for (const [method, path, body] of forbidden) {
      const response = await member.agent[method](`/api/v1${path}`)
        .set('X-CSRF-Token', member.csrf)
        .send(body);
      expect(response.status, `${method} ${path}`).toBe(403);
    }
  });
});

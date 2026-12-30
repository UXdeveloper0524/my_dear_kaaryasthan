import mongoose from 'mongoose';
import { guardedDb } from '../../lib/guarded-db.js';
import { connectToDatabase } from '../../lib/db.js';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
} from '../../errors/app-error.js';
import {
  Department,
  Team,
  Membership,
  MemberProfile,
  Leave,
  Role,
  TenantAudit,
} from './models.js';
import { User } from '../auth/models.js';
import { tenantAggregate, tenantQuery } from './repository.js';
import { authorize, grantsFor, type TenantContext } from './access.js';
import {
  managesDepartment,
  managesMember,
  leadsTeam,
  resolvedAssignments,
  scopedMemberFilter,
  scopedMembershipStages,
  assertScopedMemberCap,
  scopeCaps,
} from './scope-repository.js';
import type { PermissionKey } from '@kaaryasthan/shared';

type Id = mongoose.Types.ObjectId;
type Tx = mongoose.ClientSession;
const oid = (value: string) => new mongoose.Types.ObjectId(value);
const canonical = (value: string) => value.trim().toLowerCase();
function localDate(timezone: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const field = (name: string) =>
    parts.find((part) => part.type === name)!.value;
  return `${field('year')}-${field('month')}-${field('day')}`;
}
const conflict = (code: string) => new AppError(409, code, 'Resource conflict');
export const peopleCaps = {
  teamsPerOrganization: scopeCaps.teamsPerOrganization,
  membersPerTeam: scopeCaps.membersPerTeam,
  resolvedAssignments: scopeCaps.resolvedAssignments,
};

async function audit(
  session: Tx,
  ctx: TenantContext,
  event: string,
  subjectId: Id,
  requestId: string,
) {
  await TenantAudit.create(
    [
      {
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        event,
        subjectId,
        outcome: 'success',
        requestId,
        occurredAt: new Date(),
      },
    ],
    { session },
  );
}
async function freshActor(ctx: TenantContext, session: Tx) {
  const member = await guardedDb(Membership)
    .findOne(
      tenantQuery(
        ctx.organizationId,
        { _id: ctx.membership._id, userId: ctx.userId, status: 'active' },
        {},
        false,
      ),
    )
    .session(session);
  if (!member) throw new ForbiddenError();
  const role = await guardedDb(Role)
    .findOne(tenantQuery(ctx.organizationId, { _id: member.roleId }))
    .session(session);
  if (!role) throw new ForbiddenError();
  const touched = await guardedDb(Membership).updateOne(
    tenantQuery(
      ctx.organizationId,
      { _id: member._id, status: 'active', roleId: role._id },
      {},
      false,
    ),
    { $inc: { authorityVersion: 1 } },
    { session },
  );
  if (touched.modifiedCount !== 1) throw new ForbiddenError();
  return { ...ctx, membership: member, role } as TenantContext;
}
async function check(
  ctx: TenantContext,
  key: PermissionKey,
  session?: Tx,
  target?: {
    departmentId?: Id | null;
    teamId?: Id;
    member?: { _id: Id; departmentId?: Id | null };
  },
  onlyY = false,
) {
  const grant = grantsFor(ctx.role)[key];
  if (onlyY && grant !== 'Y') throw new ForbiddenError();
  await authorize(
    ctx,
    key,
    target
      ? {
          organizationId: ctx.organizationId,
          visible: true,
          _id:
            target.member?._id ??
            target.teamId ??
            target.departmentId ??
            undefined,
          departmentId: target.departmentId,
        }
      : undefined,
    async () =>
      target?.member
        ? managesMember(
            ctx.organizationId,
            ctx.membership._id,
            target.member,
            session,
          )
        : target?.teamId
          ? (await leadsTeam(
              ctx.organizationId,
              ctx.membership._id,
              target.teamId,
              session,
            )) ||
            (target.departmentId
              ? await managesDepartment(
                  ctx.organizationId,
                  ctx.membership._id,
                  target.departmentId,
                  session,
                )
              : false)
          : target?.departmentId
            ? managesDepartment(
                ctx.organizationId,
                ctx.membership._id,
                target.departmentId,
                session,
              )
            : false,
  );
}
async function getDepartment(org: Id, id: Id, session?: Tx) {
  const row = await guardedDb(Department)
    .findOne(tenantQuery(org, { _id: id }))
    .session(session ?? null);
  if (!row) throw new NotFoundError();
  return row;
}
async function getTeam(org: Id, id: Id, session?: Tx) {
  const row = await guardedDb(Team)
    .findOne(tenantQuery(org, { _id: id }))
    .session(session ?? null);
  if (!row) throw new NotFoundError();
  return row;
}
async function active(org: Id, memberId: Id, session: Tx, departmentId?: Id) {
  const row = await guardedDb(Membership)
    .findOne(tenantQuery(org, { _id: memberId, status: 'active' }, {}, false))
    .session(session);
  if (!row || (departmentId && !row.departmentId?.equals(departmentId)))
    throw new NotFoundError();
  const touched = await guardedDb(Membership).updateOne(
    tenantQuery(
      org,
      {
        _id: row._id,
        status: 'active',
        departmentId: row.departmentId ?? null,
      },
      {},
      false,
    ),
    { $inc: { authorityVersion: 1 } },
    { session },
  );
  if (touched.modifiedCount !== 1) throw conflict('MEMBERSHIP_CHANGED');
  return row;
}
async function transaction<T>(work: (session: Tx) => Promise<T>) {
  await connectToDatabase();
  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 11000) throw conflict('DUPLICATE_NAME');
    if (code === 112 || code === 251) throw conflict('CONCURRENT_CHANGE');
    throw error;
  }
}

export async function listDepartments(
  ctx: TenantContext,
  cursor?: Id,
  limit = 50,
) {
  await connectToDatabase();
  const grant = grantsFor(ctx.role)['departments_and_teams.view'];
  if (grant !== 'Y' && grant !== 'S') throw new ForbiddenError();
  const scope =
    grant === 'S'
      ? {
          _id: {
            $in: (
              await resolvedAssignments(ctx.organizationId, ctx.membership._id)
            ).departmentIds,
          },
        }
      : {};
  const rows = await guardedDb(Department)
    .find(
      tenantQuery(
        ctx.organizationId,
        {},
        { $and: [scope, cursor ? { _id: { $gt: cursor } } : {}] },
      ),
    )
    .sort({ _id: 1 })
    .limit(limit + 1);
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? String(rows[limit - 1]!._id) : null,
  };
}
export async function department(ctx: TenantContext, id: Id) {
  const row = await getDepartment(ctx.organizationId, id);
  await check(ctx, 'departments_and_teams.view', undefined, {
    departmentId: id,
  });
  return row;
}
export async function createDepartment(
  ctx: TenantContext,
  input: { name: string; managerId?: string | null },
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    await check(
      actor,
      'departments_and_teams.manage',
      session,
      undefined,
      true,
    );
    const [row] = await Department.create(
      [
        {
          organizationId: ctx.organizationId,
          name: input.name,
          nameCanonical: canonical(input.name),
          managerId: null,
          deletedAt: null,
        },
      ],
      { session },
    );
    if (input.managerId) {
      const manager = await active(
        ctx.organizationId,
        oid(input.managerId),
        session,
      );
      if (manager.departmentId) throw conflict('MANAGER_ALREADY_ASSIGNED');
      await guardedDb(Membership).updateOne(
        tenantQuery(ctx.organizationId, { _id: manager._id }, {}, false),
        { $set: { departmentId: row!._id } },
        { session },
      );
      row!.managerId = manager._id;
      await row!.save({ session });
    }
    await audit(session, ctx, 'department.created', row!._id, requestId);
    return row!;
  });
}
export async function updateDepartment(
  ctx: TenantContext,
  id: Id,
  input: { name?: string; managerId?: string | null },
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    const row = await getDepartment(ctx.organizationId, id, session);
    await check(
      actor,
      'departments_and_teams.manage',
      session,
      { departmentId: id },
      input.managerId !== undefined,
    );
    if (input.name) {
      row.name = input.name;
      row.nameCanonical = canonical(input.name);
    }
    if (input.managerId !== undefined) {
      if (row.managerId)
        await active(ctx.organizationId, row.managerId, session);
      if (input.managerId)
        await active(ctx.organizationId, oid(input.managerId), session, id);
      row.managerId = input.managerId ? oid(input.managerId) : null;
    }
    await row.save({ session });
    await audit(session, ctx, 'department.updated', row._id, requestId);
    return row;
  });
}
export async function deleteDepartment(
  ctx: TenantContext,
  id: Id,
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    await check(
      actor,
      'departments_and_teams.manage',
      session,
      undefined,
      true,
    );
    const row = await getDepartment(ctx.organizationId, id, session);
    const teams = await guardedDb(Team)
      .find(tenantQuery(ctx.organizationId, { departmentId: id }))
      .limit(1)
      .session(session);
    if (teams.length) throw conflict('DEPARTMENT_HAS_TEAMS');
    const members = await guardedDb(Membership)
      .find(tenantQuery(ctx.organizationId, { departmentId: id }, {}, false))
      .session(session);
    for (const member of members) {
      await guardedDb(Membership).updateOne(
        tenantQuery(
          ctx.organizationId,
          { _id: member._id, departmentId: id },
          {},
          false,
        ),
        { $set: { departmentId: null }, $inc: { authorityVersion: 1 } },
        { session },
      );
      await audit(
        session,
        ctx,
        'membership.department_cleared',
        member._id,
        requestId,
      );
    }
    row.managerId = null;
    row.deletedAt = new Date();
    await row.save({ session });
    await audit(session, ctx, 'department.deleted', row._id, requestId);
    return { deleted: true };
  });
}

export async function listTeams(ctx: TenantContext, cursor?: Id, limit = 50) {
  await connectToDatabase();
  const grant = grantsFor(ctx.role)['departments_and_teams.view'];
  if (grant !== 'Y' && grant !== 'S') throw new ForbiddenError();
  const assignments =
    grant === 'S'
      ? await resolvedAssignments(ctx.organizationId, ctx.membership._id)
      : null;
  const scope = assignments
    ? {
        $or: [
          {
            departmentId: {
              $in: assignments.departmentIds,
            },
          },
          {
            _id: {
              $in: assignments.teams.map((row) => row._id),
            },
          },
        ],
      }
    : {};
  const rows = await guardedDb(Team)
    .find(
      tenantQuery(
        ctx.organizationId,
        {},
        { $and: [scope, cursor ? { _id: { $gt: cursor } } : {}] },
      ),
    )
    .sort({ _id: 1 })
    .limit(limit + 1);
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? String(rows[limit - 1]!._id) : null,
  };
}
export async function team(ctx: TenantContext, id: Id) {
  const row = await getTeam(ctx.organizationId, id);
  await check(ctx, 'departments_and_teams.view', undefined, {
    teamId: id,
    departmentId: row.departmentId,
  });
  return row;
}
export async function createTeam(
  ctx: TenantContext,
  input: { departmentId: string; name: string; leadId?: string | null },
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    const department = await getDepartment(
      ctx.organizationId,
      oid(input.departmentId),
      session,
    );
    await check(actor, 'departments_and_teams.manage', session, {
      departmentId: department._id,
    });
    const existing = await guardedDb(Team)
      .find(tenantQuery(ctx.organizationId, {}))
      .limit(peopleCaps.teamsPerOrganization)
      .session(session);
    if (existing.length >= peopleCaps.teamsPerOrganization)
      throw new AppError(409, 'TEAM_LIMIT', 'Team limit reached');
    const lead = input.leadId
      ? await active(
          ctx.organizationId,
          oid(input.leadId),
          session,
          department._id,
        )
      : null;
    const [row] = await Team.create(
      [
        {
          organizationId: ctx.organizationId,
          departmentId: department._id,
          name: input.name,
          nameCanonical: canonical(input.name),
          leadId: lead?._id ?? null,
          memberIds: lead ? [lead._id] : [],
          deletedAt: null,
        },
      ],
      { session },
    );
    await audit(session, ctx, 'team.created', row!._id, requestId);
    return row!;
  });
}
export async function updateTeam(
  ctx: TenantContext,
  id: Id,
  input: { name?: string; leadId?: string | null },
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    const row = await getTeam(ctx.organizationId, id, session);
    await check(actor, 'departments_and_teams.manage', session, {
      teamId: id,
      departmentId: row.departmentId,
    });
    if (input.name) {
      row.name = input.name;
      row.nameCanonical = canonical(input.name);
    }
    if (input.leadId !== undefined) {
      if (row.leadId)
        await active(ctx.organizationId, row.leadId, session, row.departmentId);
      if (input.leadId) {
        const lead = await active(
          ctx.organizationId,
          oid(input.leadId),
          session,
          row.departmentId,
        );
        if (!row.memberIds.some((memberId) => memberId.equals(lead._id)))
          throw conflict('LEAD_NOT_TEAM_MEMBER');
        row.leadId = lead._id;
      } else row.leadId = null;
    }
    await row.save({ session });
    await audit(session, ctx, 'team.updated', row._id, requestId);
    return row;
  });
}
export async function deleteTeam(
  ctx: TenantContext,
  id: Id,
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    const row = await getTeam(ctx.organizationId, id, session);
    await check(actor, 'departments_and_teams.manage', session, {
      teamId: id,
      departmentId: row.departmentId,
    });
    if (row.leadId)
      await active(ctx.organizationId, row.leadId, session, row.departmentId);
    row.leadId = null;
    row.memberIds = [];
    row.deletedAt = new Date();
    await row.save({ session });
    await audit(session, ctx, 'team.deleted', row._id, requestId);
    return { deleted: true };
  });
}
export async function changeTeamMember(
  ctx: TenantContext,
  teamId: Id,
  memberId: Id,
  add: boolean,
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    const row = await getTeam(ctx.organizationId, teamId, session);
    await check(actor, 'departments_and_teams.manage', session, {
      teamId,
      departmentId: row.departmentId,
    });
    await active(ctx.organizationId, memberId, session, row.departmentId);
    const present = row.memberIds.some((id) => id.equals(memberId));
    if (add && !present) {
      if (row.memberIds.length >= peopleCaps.membersPerTeam)
        throw new AppError(
          409,
          'TEAM_MEMBER_LIMIT',
          'Team member limit reached',
        );
      row.memberIds.push(memberId);
    }
    if (!add && present) {
      row.memberIds = row.memberIds.filter((id) => !id.equals(memberId));
      if (row.leadId?.equals(memberId)) {
        row.leadId = null;
        await audit(session, ctx, 'team.lead_cleared', teamId, requestId);
      }
    }
    await row.save({ session });
    await audit(
      session,
      ctx,
      add ? 'team.member_added' : 'team.member_removed',
      teamId,
      requestId,
    );
    return { changed: true };
  });
}
export async function changeDepartmentMembership(
  ctx: TenantContext,
  memberId: Id,
  departmentId: Id | null,
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    await check(
      actor,
      'departments_and_teams.manage',
      session,
      undefined,
      true,
    );
    const member = await active(ctx.organizationId, memberId, session);
    if (
      (!member.departmentId && !departmentId) ||
      (member.departmentId &&
        departmentId &&
        member.departmentId.equals(departmentId))
    )
      return { changed: false };
    if (departmentId) {
      await getDepartment(ctx.organizationId, departmentId, session);
      const claimed = await guardedDb(Department).updateOne(
        tenantQuery(ctx.organizationId, { _id: departmentId }),
        { $inc: { authorityVersion: 1 } },
        { session },
      );
      if (claimed.modifiedCount !== 1) throw new NotFoundError();
    }
    if (member.departmentId) {
      const old = member.departmentId;
      const teams = await guardedDb(Team)
        .find(
          tenantQuery(ctx.organizationId, {
            departmentId: old,
            memberIds: memberId,
          }),
        )
        .session(session);
      for (const team of teams) {
        team.memberIds = team.memberIds.filter((id) => !id.equals(memberId));
        if (team.leadId?.equals(memberId)) {
          team.leadId = null;
          await audit(session, ctx, 'team.lead_cleared', team._id, requestId);
        }
        await team.save({ session });
      }
      await guardedDb(Department).updateOne(
        tenantQuery(ctx.organizationId, { _id: old, managerId: memberId }),
        { $set: { managerId: null } },
        { session },
      );
    }
    await guardedDb(Membership).updateOne(
      tenantQuery(
        ctx.organizationId,
        { _id: memberId, status: 'active' },
        {},
        false,
      ),
      { $set: { departmentId } },
      { session },
    );
    await audit(
      session,
      ctx,
      'membership.department_changed',
      memberId,
      requestId,
    );
    return { changed: true };
  });
}
export async function clearAssignments(
  organizationId: Id,
  actorId: Id,
  memberId: Id,
  session: Tx,
  requestId: string,
) {
  const ctx = { organizationId, userId: actorId } as TenantContext;
  const managed = await guardedDb(Department)
    .find(tenantQuery(ctx.organizationId, { managerId: memberId }))
    .session(session);
  for (const department of managed) {
    department.managerId = null;
    await department.save({ session });
    await audit(
      session,
      ctx,
      'department.manager_cleared',
      department._id,
      requestId,
    );
  }
  const teams = await guardedDb(Team)
    .find(
      tenantQuery(
        ctx.organizationId,
        {},
        { $or: [{ leadId: memberId }, { memberIds: memberId }] },
      ),
    )
    .session(session);
  for (const team of teams) {
    if (team.leadId?.equals(memberId)) {
      team.leadId = null;
      await audit(session, ctx, 'team.lead_cleared', team._id, requestId);
    }
    team.memberIds = team.memberIds.filter((id) => !id.equals(memberId));
    await team.save({ session });
  }
}

export async function profile(ctx: TenantContext) {
  await connectToDatabase();
  const row = await guardedDb(MemberProfile).findOne(
    tenantQuery(ctx.organizationId, { userId: ctx.userId }, {}, false),
  );
  const user = await guardedDb(User).findOne({ _id: ctx.userId });
  return {
    timezone: row?.timezone ?? user?.timezone ?? 'Asia/Kolkata',
    availability: row?.availability ?? 'available',
    workingHours: row?.workingHours ?? [],
  };
}
export async function updateProfile(
  ctx: TenantContext,
  input: {
    timezone?: string;
    availability?: 'available' | 'busy' | 'away' | 'on_leave';
    workingHours?: {
      weekday: number;
      startMinute: number;
      endMinute: number;
    }[];
  },
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    if (!grantsFor(actor.role)['profile.self_manage'])
      throw new ForbiddenError();
    const current = await guardedDb(MemberProfile)
      .findOne(
        tenantQuery(ctx.organizationId, { userId: ctx.userId }, {}, false),
      )
      .session(session);
    const row =
      current ??
      new MemberProfile({
        organizationId: ctx.organizationId,
        userId: ctx.userId,
      });
    Object.assign(row, input);
    await row.save({ session });
    await audit(session, ctx, 'profile.updated', row._id, requestId);
    return row;
  });
}

export async function createLeave(
  ctx: TenantContext,
  input: { startDate: string; endDate: string },
  timezone: string,
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    if (!grantsFor(actor.role)['leave.request']) throw new ForbiddenError();
    const today = localDate(timezone);
    if (
      input.startDate < today ||
      input.endDate > localDate(timezone, new Date(Date.now() + 366 * 86400000))
    )
      throw new AppError(400, 'INVALID_LEAVE_DATES', 'Invalid leave dates');
    const overlaps = await guardedDb(Leave)
      .findOne(
        tenantQuery(
          ctx.organizationId,
          { userId: ctx.userId },
          {
            status: { $in: ['pending', 'approved'] },
            startDate: { $lte: input.endDate },
            endDate: { $gte: input.startDate },
          },
          false,
        ),
      )
      .session(session);
    if (overlaps) throw conflict('LEAVE_OVERLAP');
    const [row] = await Leave.create(
      [
        {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          ...input,
          timezone,
          status: 'pending',
        },
      ],
      { session },
    );
    await audit(session, ctx, 'leave.requested', row!._id, requestId);
    return row!;
  });
}
export async function listLeave(
  ctx: TenantContext,
  kind: 'mine' | 'pending',
  cursor?: Id,
  limit = 50,
) {
  await connectToDatabase();
  const grant = grantsFor(ctx.role)[
    kind === 'mine' ? 'leave.request' : 'leave.approve'
  ];
  if (kind === 'mine' ? !grant : grant !== 'Y' && grant !== 'S')
    throw new ForbiddenError();
  if (kind === 'pending' && grant === 'S') {
    const scope = await scopedMemberFilter(
      ctx.organizationId,
      ctx.membership._id,
    );
    await assertScopedMemberCap(ctx.organizationId, scope);
    const scopedRows = await tenantAggregate(
      Leave,
      ctx.organizationId,
      [
        { $match: { status: 'pending', userId: { $ne: ctx.userId } } },
        ...(cursor
          ? [{ $match: { _id: { $gt: cursor } } } as mongoose.PipelineStage]
          : []),
        {
          $lookup: {
            from: 'memberships',
            let: { requesterId: '$userId' },
            pipeline: [
              {
                $match: {
                  status: 'active',
                  $expr: { $eq: ['$userId', '$$requesterId'] },
                },
              },
              ...scopedMembershipStages(scope),
              { $limit: 1 },
            ],
            as: 'visibleMembers',
          },
        } as unknown as mongoose.PipelineStage.Lookup,
        { $match: { 'visibleMembers.0': { $exists: true } } },
        { $sort: { _id: 1 } },
        { $limit: limit + 1 },
      ],
      false,
    );
    const page = scopedRows.map((row) => Leave.hydrate(row));
    return {
      items: page.slice(0, limit),
      nextCursor: page.length > limit ? String(page[limit - 1]!._id) : null,
    };
  }
  const rows = await guardedDb(Leave)
    .find(
      tenantQuery(
        ctx.organizationId,
        kind === 'mine' ? { userId: ctx.userId } : { status: 'pending' },
        cursor ? { _id: { $gt: cursor } } : {},
        false,
      ),
    )
    .sort({ _id: 1 })
    .limit(limit + 1);
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? String(rows[limit - 1]!._id) : null,
  };
}
export async function decideLeave(
  ctx: TenantContext,
  leaveId: Id,
  decision: 'approved' | 'rejected' | 'cancelled',
  requestId: string,
) {
  return transaction(async (session) => {
    const actor = await freshActor(ctx, session);
    const row = await guardedDb(Leave)
      .findOne(tenantQuery(ctx.organizationId, { _id: leaveId }, {}, false))
      .session(session);
    if (!row) throw new NotFoundError();
    if (decision === 'cancelled') {
      if (!row.userId.equals(ctx.userId)) throw new NotFoundError();
      if (!grantsFor(actor.role)['leave.request']) throw new ForbiddenError();
      if (row.status === 'approved' && row.startDate <= localDate(row.timezone))
        throw conflict('LEAVE_STARTED');
      if (!['pending', 'approved'].includes(row.status))
        throw conflict('LEAVE_DECIDED');
    } else {
      if (row.userId.equals(ctx.userId)) throw new ForbiddenError();
      const requester = await guardedDb(Membership)
        .findOne(
          tenantQuery(
            ctx.organizationId,
            { userId: row.userId, status: 'active' },
            {},
            false,
          ),
        )
        .session(session);
      if (!requester) throw new NotFoundError();
      await check(actor, 'leave.approve', session, { member: requester });
      await active(ctx.organizationId, requester._id, session);
      if (row.status !== 'pending') throw conflict('LEAVE_DECIDED');
    }
    const changed = await guardedDb(Leave).updateOne(
      tenantQuery(
        ctx.organizationId,
        { _id: leaveId, status: row.status },
        {},
        false,
      ),
      {
        $set: {
          status: decision,
          decidedAt: new Date(),
          decidedBy: ctx.userId,
        },
      },
      { session },
    );
    if (changed.modifiedCount !== 1) throw conflict('LEAVE_DECIDED');
    await audit(session, ctx, `leave.${decision}`, leaveId, requestId);
    return { status: decision };
  });
}

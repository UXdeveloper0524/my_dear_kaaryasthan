import { guardedDb } from '../../lib/guarded-db.js';
import mongoose from 'mongoose';
import { connectToDatabase } from '../../lib/db.js';
import { AppError, NotFoundError } from '../../errors/app-error.js';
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
} from './models.js';
import { clearAssignments } from './structure-repository.js';
import {
  managesDepartment,
  leadsTeam,
  managesMember,
  scopeCaps,
  assertScopedMemberCap,
  type MemberScope,
} from './scope-repository.js';
import { AuthNotification, Session, User } from '../auth/models.js';
import { tenantQuery } from './repository.js';
import { authorize, assertRoleGrant, grantsFor } from './access.js';
import { decrypt } from '../../lib/auth-crypto.js';
import { getMailer } from '../../lib/auth-mailer.js';

type Id = mongoose.Types.ObjectId;
type Tx = mongoose.ClientSession;
const denied = () =>
  new AppError(409, 'MEMBERSHIP_CONFLICT', 'Membership change unavailable');

async function checkMemberWriteScope(
  organizationId: Id,
  actorId: Id,
  target: { _id: Id; departmentId?: Id | null; roleId: Id },
  session: Tx,
) {
  const actor = await memberByUser(organizationId, actorId, session);
  const targetRole = await guardedDb(Role)
    .findOne(tenantQuery(organizationId, { _id: target.roleId }))
    .session(session);
  if (!actor || actor.membership.status !== 'active' || !targetRole)
    throw denied();
  const grant = grantsFor(actor.role)['members.invite_and_deactivate'];
  if (!grant || actor.role.rank <= targetRole.rank) throw denied();
  if (
    grant === 'S' &&
    !(await managesMember(
      organizationId,
      actor.membership._id,
      target,
      session,
    ))
  )
    throw new NotFoundError();
  if (grant !== 'Y' && grant !== 'S') throw denied();
  const claimed = await guardedDb(Membership).updateOne(
    tenantQuery(
      organizationId,
      { _id: actor.membership._id, status: 'active', roleId: actor.role._id },
      {},
      false,
    ),
    { $inc: { authorityVersion: 1 } },
    { session },
  );
  if (claimed.modifiedCount !== 1) throw denied();
  return actor;
}

async function checkInvitationWriteScope(
  organizationId: Id,
  actorId: Id,
  invitation: { roleId: Id; departmentId?: Id | null; teamId?: Id | null },
  session: Tx,
) {
  const actor = await memberByUser(organizationId, actorId, session);
  const invitedRole = await guardedDb(Role)
    .findOne(tenantQuery(organizationId, { _id: invitation.roleId }))
    .session(session);
  if (!actor || actor.membership.status !== 'active' || !invitedRole)
    throw new NotFoundError();
  const grant = grantsFor(actor.role)['members.invite_and_deactivate'];
  if ((grant !== 'Y' && grant !== 'S') || actor.role.rank <= invitedRole.rank)
    throw new NotFoundError();
  if (grant === 'S') {
    const assignment = await resolveInvitationAssignment(
      organizationId,
      invitation.departmentId ?? undefined,
      invitation.teamId ?? undefined,
      session,
    );
    if (
      !(
        assignment.departmentId &&
        (await managesDepartment(
          organizationId,
          actor.membership._id,
          assignment.departmentId,
          session,
        ))
      ) &&
      !(
        assignment.teamId &&
        (await leadsTeam(
          organizationId,
          actor.membership._id,
          assignment.teamId,
          session,
        ))
      )
    )
      throw new NotFoundError();
  }
  const claimed = await guardedDb(Membership).updateOne(
    tenantQuery(
      organizationId,
      { _id: actor.membership._id, status: 'active', roleId: actor.role._id },
      {},
      false,
    ),
    { $inc: { authorityVersion: 1 } },
    { session },
  );
  if (claimed.modifiedCount !== 1) throw new NotFoundError();
}

export async function resolveInvitationAssignment(
  organizationId: Id,
  departmentId?: Id,
  teamId?: Id,
  session?: Tx,
) {
  await connectToDatabase();
  const department = departmentId
    ? await guardedDb(Department)
        .findOne(tenantQuery(organizationId, { _id: departmentId }))
        .session(session ?? null)
    : null;
  const team = teamId
    ? await guardedDb(Team)
        .findOne(tenantQuery(organizationId, { _id: teamId }))
        .session(session ?? null)
    : null;
  if (
    (departmentId && !department) ||
    (teamId && !team) ||
    (team && department && !team.departmentId.equals(department._id))
  )
    throw new NotFoundError();
  return {
    departmentId: department?._id ?? team?.departmentId ?? null,
    teamId: team?._id ?? null,
  };
}

async function audit(
  session: Tx,
  organizationId: Id,
  actorId: Id,
  event: string,
  subjectId: Id,
  requestId: string,
  outcome = 'success',
) {
  await TenantAudit.create(
    [
      {
        organizationId,
        actorId,
        event,
        subjectId,
        outcome,
        requestId,
        occurredAt: new Date(),
      },
    ],
    { session },
  );
}
export async function denialAudit(
  organizationId: Id,
  actorId: Id,
  subjectId: Id,
  requestId: string,
) {
  await connectToDatabase();
  await TenantAudit.create({
    organizationId,
    actorId,
    event: 'membership.change_denied',
    subjectId,
    outcome: 'denied',
    requestId,
    occurredAt: new Date(),
  });
}
export async function invitationDeliveryFailure(
  organizationId: Id,
  actorId: Id,
  invitationId: Id,
  tokenHmac: string,
  requestId: string,
) {
  await connectToDatabase();
  const changed = await guardedDb(Invitation).updateOne(
    tenantQuery(
      organizationId,
      { _id: invitationId, tokenHmac, state: 'pending' },
      {},
      false,
    ),
    { $set: { deliveryStatus: 'failed', lastDeliveryAttemptAt: new Date() } },
  );
  if (changed.modifiedCount !== 1) return;
  await TenantAudit.create({
    organizationId,
    actorId,
    event: 'invitation.delivery_failed',
    subjectId: invitationId,
    outcome: 'failed',
    requestId,
    occurredAt: new Date(),
  });
}
export async function invitationDeliverySuccess(
  organizationId: Id,
  invitationId: Id,
  tokenHmac: string,
) {
  await connectToDatabase();
  await guardedDb(Invitation).updateOne(
    tenantQuery(
      organizationId,
      { _id: invitationId, tokenHmac, state: 'pending' },
      {},
      false,
    ),
    { $set: { deliveryStatus: 'sent', lastDeliveryAttemptAt: new Date() } },
  );
}
export async function listMembers(
  organizationId: Id,
  cursor?: Id,
  limit = 50,
  scopeFilter: Record<string, unknown> = {},
  memberScope?: MemberScope,
) {
  await connectToDatabase();
  if (memberScope) await assertScopedMemberCap(organizationId, memberScope);
  const rows = memberScope
    ? await listScopedMemberPage(organizationId, memberScope, cursor, limit + 1)
    : await guardedDb(Membership)
        .find(
          tenantQuery(
            organizationId,
            { status: 'active' },
            { $and: [scopeFilter, cursor ? { _id: { $gt: cursor } } : {}] },
            false,
          ),
        )
        .sort({ _id: 1 })
        .limit(limit + 1);
  const page = rows.slice(0, limit);
  const users = await guardedDb(User).find({
    _id: { $in: page.map((item) => item.userId) },
  });
  const roles = await guardedDb(Role).find(
    tenantQuery(
      organizationId,
      {},
      { _id: { $in: page.map((item) => item.roleId) } },
    ),
  );
  return {
    page,
    users,
    roles,
    nextCursor: rows.length > limit ? String(page.at(-1)!._id) : null,
  };
}

async function listScopedMemberPage(
  organizationId: Id,
  scope: MemberScope,
  cursor: Id | undefined,
  pageSize: number,
) {
  const teamsByDepartment = new Map<
    string,
    { departmentId: Id; memberIds: Map<string, Id> }
  >();
  for (const team of scope.teams) {
    const key = String(team.departmentId);
    const group = teamsByDepartment.get(key) ?? {
      departmentId: team.departmentId,
      memberIds: new Map<string, Id>(),
    };
    for (const memberId of team.memberIds)
      group.memberIds.set(String(memberId), memberId);
    teamsByDepartment.set(key, group);
  }
  const branches = await Promise.all([
    ...scope.departmentIds.map((departmentId) =>
      guardedDb(Membership)
        .find(
          tenantQuery(
            organizationId,
            { departmentId, status: 'active' },
            cursor ? { _id: { $gt: cursor } } : {},
            false,
          ),
        )
        .sort({ _id: 1 })
        .limit(pageSize),
    ),
    ...[...teamsByDepartment.values()].map(async (group) => {
      const ids = [...group.memberIds.values()]
        .filter(
          (memberId) =>
            !cursor || memberId.toHexString() > cursor.toHexString(),
        )
        .sort((left, right) =>
          left.toHexString().localeCompare(right.toHexString()),
        );
      const found: Awaited<ReturnType<typeof teamMemberBatch>> = [];
      for (
        let offset = 0;
        offset < ids.length && found.length < pageSize;
        offset += pageSize
      ) {
        const batch = await teamMemberBatch(
          organizationId,
          group.departmentId,
          ids.slice(offset, offset + pageSize),
          pageSize - found.length,
        );
        found.push(...batch);
      }
      return found;
    }),
  ]);
  const unique = new Map(branches.flat().map((row) => [String(row._id), row]));
  return [...unique.values()]
    .sort((left, right) => String(left._id).localeCompare(String(right._id)))
    .slice(0, pageSize);
}

function teamMemberBatch(
  organizationId: Id,
  departmentId: Id,
  ids: Id[],
  limit: number,
) {
  return guardedDb(Membership)
    .find(
      tenantQuery(
        organizationId,
        { departmentId, status: 'active' },
        { _id: { $in: ids } },
        false,
      ),
    )
    .sort({ _id: 1 })
    .limit(limit)
    .exec();
}
export async function memberById(organizationId: Id, memberId: Id) {
  await connectToDatabase();
  const membership = await guardedDb(Membership).findOne(
    tenantQuery(organizationId, { _id: memberId }, {}, false),
  );
  if (!membership) throw new NotFoundError();
  const [user, role] = await Promise.all([
    User.findById(membership.userId),
    guardedDb(Role).findOne(
      tenantQuery(organizationId, { _id: membership.roleId }),
    ),
  ]);
  if (!user || !role) throw new NotFoundError();
  return { membership, user, role };
}
export async function memberByUser(
  organizationId: Id,
  userId: Id,
  session?: Tx,
) {
  await connectToDatabase();
  const membership = await guardedDb(Membership)
    .findOne(tenantQuery(organizationId, { userId }, {}, false))
    .session(session ?? null);
  if (!membership) return null;
  const role = await guardedDb(Role)
    .findOne(tenantQuery(organizationId, { _id: membership.roleId }))
    .session(session ?? null);
  return role ? { membership, role } : null;
}
export async function getOrganizationForPeople(organizationId: Id) {
  await connectToDatabase();
  const org = await guardedDb(Organization).findOne({
    _id: organizationId,
    deletedAt: { $type: 'null' },
  });
  if (!org) throw new NotFoundError();
  return org;
}
export async function getPeopleRole(organizationId: Id, roleId: Id) {
  await connectToDatabase();
  const role = await guardedDb(Role).findOne(
    tenantQuery(organizationId, { _id: roleId }),
  );
  if (!role) throw new NotFoundError();
  return role;
}
export async function listInvitations(
  organizationId: Id,
  cursor?: Id,
  limit = 50,
  scopeFilter: Record<string, unknown> = {},
) {
  await connectToDatabase();
  const rows = await guardedDb(Invitation)
    .find(
      tenantQuery(
        organizationId,
        {},
        { $and: [scopeFilter, cursor ? { _id: { $gt: cursor } } : {}] },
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
export async function invitationById(organizationId: Id, invitationId: Id) {
  await connectToDatabase();
  const row = await guardedDb(Invitation).findOne(
    tenantQuery(organizationId, { _id: invitationId }, {}, false),
  );
  if (!row) throw new NotFoundError();
  return row;
}
export async function createInvitation(input: {
  organizationId: Id;
  inviterId: Id;
  emailLookupHmac: string;
  emailEncrypted: { keyVersion: number; value: string };
  roleId: Id;
  departmentId?: Id;
  teamId?: Id;
  tokenPrefix: string;
  tokenHmac: string;
  keyVersion: number;
  requestId: string;
}) {
  await connectToDatabase();
  try {
    return await mongoose.connection.transaction(async (session) => {
      const now = new Date();
      const inviter = await memberByUser(
        input.organizationId,
        input.inviterId,
        session,
      );
      const role = await guardedDb(Role)
        .findOne(tenantQuery(input.organizationId, { _id: input.roleId }))
        .session(session);
      if (
        !inviter ||
        inviter.membership.status !== 'active' ||
        !role ||
        role.builtInKey === 'Owner'
      )
        throw new NotFoundError();
      const grant = grantsFor(inviter.role)['members.invite_and_deactivate'];
      if ((grant !== 'Y' && grant !== 'S') || inviter.role.rank <= role.rank)
        throw new NotFoundError();
      assertRoleGrant(
        {
          organizationId: input.organizationId,
          userId: input.inviterId,
          membership: inviter.membership,
          role: inviter.role,
        },
        role.rank,
        grantsFor(role),
      );
      const assignment = await resolveInvitationAssignment(
        input.organizationId,
        input.departmentId,
        input.teamId,
        session,
      );
      if (
        grant === 'S' &&
        !(
          assignment.teamId &&
          (await leadsTeam(
            input.organizationId,
            inviter.membership._id,
            assignment.teamId,
            session,
          ))
        ) &&
        !(
          assignment.departmentId &&
          (await managesDepartment(
            input.organizationId,
            inviter.membership._id,
            assignment.departmentId,
            session,
          ))
        )
      )
        throw new NotFoundError();
      if (grant === 'S' && !assignment.departmentId && !assignment.teamId)
        throw new NotFoundError();
      const claimed = await guardedDb(Membership).updateOne(
        tenantQuery(
          input.organizationId,
          {
            _id: inviter.membership._id,
            status: 'active',
            roleId: inviter.role._id,
          },
          {},
          false,
        ),
        { $inc: { authorityVersion: 1 } },
        { session },
      );
      if (claimed.modifiedCount !== 1) throw new NotFoundError();
      const stale = await guardedDb(Invitation)
        .findOne(
          tenantQuery(
            input.organizationId,
            { emailLookupHmac: input.emailLookupHmac, state: 'pending' },
            { expiresAt: { $lte: now } },
            false,
          ),
        )
        .session(session);
      if (stale) {
        await guardedDb(Invitation).updateOne(
          tenantQuery(
            input.organizationId,
            { _id: stale._id, state: 'pending' },
            {},
            false,
          ),
          { $set: { state: 'expired' } },
          { session },
        );
        await guardedDb(LookupRoute).updateOne(
          {
            kind: 'invitation',
            tokenPrefix: stale.tokenPrefix,
            state: 'active',
          },
          { $set: { state: 'inactive' } },
          { session },
        );
        await audit(
          session,
          input.organizationId,
          input.inviterId,
          'invitation.expired',
          stale._id,
          input.requestId,
        );
      }
      const [invitation] = await Invitation.create(
        [
          {
            ...input,
            state: 'pending',
            expiresAt: new Date(now.getTime() + 7 * 86400000),
            lastSentAt: now,
            resendDay: now.toISOString().slice(0, 10),
            resendCount: 0,
          },
        ],
        { session },
      );
      await LookupRoute.create(
        [
          {
            kind: 'invitation',
            tokenPrefix: input.tokenPrefix,
            organizationId: input.organizationId,
            targetId: invitation!._id,
            state: 'active',
            expiresAt: invitation!.expiresAt,
          },
        ],
        { session },
      );
      await audit(
        session,
        input.organizationId,
        input.inviterId,
        'invitation.created',
        invitation!._id,
        input.requestId,
      );
      return invitation!;
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(409, 'INVITATION_PENDING', 'Invitation unavailable');
    throw error;
  }
}
export async function changeInvitationState(
  organizationId: Id,
  invitationId: Id,
  actorId: Id,
  state: 'revoked' | 'expired',
  requestId: string,
) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const changed = await guardedDb(Invitation).findOneAndUpdate(
      tenantQuery(
        organizationId,
        { _id: invitationId, state: 'pending' },
        {},
        false,
      ),
      { $set: { state } },
      { session, returnDocument: 'after' },
    );
    if (!changed) return false;
    if (state === 'revoked')
      await checkInvitationWriteScope(
        organizationId,
        actorId,
        changed,
        session,
      );
    await guardedDb(LookupRoute).updateOne(
      { kind: 'invitation', tokenPrefix: changed.tokenPrefix, state: 'active' },
      { $set: { state: 'inactive' } },
      { session },
    );
    await audit(
      session,
      organizationId,
      actorId,
      `invitation.${state}`,
      changed._id,
      requestId,
    );
    return true;
  });
}
export async function resendInvitation(
  organizationId: Id,
  invitationId: Id,
  actorId: Id,
  tokenPrefix: string,
  tokenHmac: string,
  keyVersion: number,
  requestId: string,
) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const row = await guardedDb(Invitation)
      .findOne(
        tenantQuery(
          organizationId,
          { _id: invitationId, state: 'pending' },
          {},
          false,
        ),
      )
      .session(session);
    if (!row || row.expiresAt <= now) return null;
    await checkInvitationWriteScope(organizationId, actorId, row, session);
    if (row.lastSentAt && now.getTime() - row.lastSentAt.getTime() < 60000)
      throw new AppError(429, 'INVITATION_COOLDOWN', 'Too many requests');
    if (row.resendDay === day && row.resendCount >= 5)
      throw new AppError(429, 'INVITATION_COOLDOWN', 'Too many requests');
    const priorPrefix = row.tokenPrefix;
    row.tokenPrefix = tokenPrefix;
    row.tokenHmac = tokenHmac;
    row.keyVersion = keyVersion;
    row.deliveryStatus = 'pending';
    row.lastSentAt = now;
    row.resendCount = row.resendDay === day ? row.resendCount + 1 : 1;
    row.resendDay = day;
    row.expiresAt = new Date(now.getTime() + 7 * 86400000);
    await row.save({ session });
    await guardedDb(LookupRoute).updateOne(
      { kind: 'invitation', tokenPrefix: priorPrefix, state: 'active' },
      { $set: { state: 'inactive' } },
      { session },
    );
    await LookupRoute.create(
      [
        {
          kind: 'invitation',
          tokenPrefix,
          organizationId,
          targetId: row._id,
          state: 'active',
          expiresAt: row.expiresAt,
        },
      ],
      { session },
    );
    await audit(
      session,
      organizationId,
      actorId,
      'invitation.resent',
      row._id,
      requestId,
    );
    return row;
  });
}
export async function routeInvitation(tokenPrefix: string) {
  await connectToDatabase();
  const route = await guardedDb(LookupRoute).findOne({
    kind: 'invitation',
    tokenPrefix,
    state: 'active',
  });
  if (route && route.expiresAt <= new Date()) {
    const invitation = await guardedDb(Invitation).findOne(
      tenantQuery(route.organizationId, { _id: route.targetId }, {}, false),
    );
    if (invitation)
      await changeInvitationState(
        route.organizationId,
        route.targetId,
        invitation.inviterId,
        'expired',
        'expiry-check',
      );
    return null;
  }
  return route;
}
export async function acceptInvitation(input: {
  organizationId: Id;
  invitationId: Id;
  tokenHmac: string;
  userId: Id;
  sessionId: Id;
  requestId: string;
}) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const now = new Date();
    const invitation = await guardedDb(Invitation)
      .findOne(
        tenantQuery(
          input.organizationId,
          {
            _id: input.invitationId,
            state: 'pending',
            tokenHmac: input.tokenHmac,
          },
          { expiresAt: { $gt: now } },
          false,
        ),
      )
      .session(session);
    if (!invitation) return false;
    const inviter = await memberByUser(
      input.organizationId,
      invitation.inviterId,
      session,
    );
    const inviterUser = await User.findById(invitation.inviterId).session(
      session,
    );
    const role = await guardedDb(Role)
      .findOne(tenantQuery(input.organizationId, { _id: invitation.roleId }))
      .session(session);
    if (
      !inviter ||
      !inviterUser ||
      inviterUser.status !== 'active' ||
      !inviterUser.verifiedAt ||
      inviter.membership.status !== 'active' ||
      !role ||
      role.builtInKey === 'Owner' ||
      inviter.role.rank <= role.rank
    )
      return false;
    try {
      await authorize(
        {
          userId: invitation.inviterId,
          organizationId: input.organizationId,
          membership: inviter.membership,
          role: inviter.role,
        },
        'members.invite_and_deactivate',
      );
    } catch {
      return false;
    }
    const grant = grantsFor(inviter.role)['members.invite_and_deactivate'];
    if (grant !== 'Y' && grant !== 'S') return false;
    const department = invitation.departmentId
      ? await guardedDb(Department)
          .findOne(
            tenantQuery(input.organizationId, { _id: invitation.departmentId }),
          )
          .session(session)
      : null;
    const team = invitation.teamId
      ? await guardedDb(Team)
          .findOne(
            tenantQuery(input.organizationId, { _id: invitation.teamId }),
          )
          .session(session)
      : null;
    if (
      (invitation.departmentId && !department) ||
      (invitation.teamId && !team) ||
      (team && (!department || !team.departmentId.equals(department._id)))
    )
      return false;
    if (
      grant === 'S' &&
      !(
        team &&
        (await leadsTeam(
          input.organizationId,
          inviter.membership._id,
          team._id,
          session,
        ))
      ) &&
      !(
        department &&
        (await managesDepartment(
          input.organizationId,
          inviter.membership._id,
          department._id,
          session,
        ))
      )
    )
      return false;
    if (grant === 'S' && !department && !team) return false;
    if (team && team.memberIds.length >= scopeCaps.membersPerTeam)
      throw new AppError(409, 'TEAM_MEMBER_LIMIT', 'Team member limit reached');
    try {
      assertRoleGrant(
        {
          userId: invitation.inviterId,
          organizationId: input.organizationId,
          membership: inviter.membership,
          role: inviter.role,
        },
        role.rank,
        grantsFor(role),
      );
    } catch {
      return false;
    }
    const locked = await guardedDb(Membership).updateOne(
      tenantQuery(
        input.organizationId,
        {
          _id: inviter.membership._id,
          roleId: inviter.role._id,
          status: 'active',
        },
        {},
        false,
      ),
      { $inc: { authorityVersion: 1 } },
      { session },
    );
    if (locked.modifiedCount !== 1) return false;
    const existing = await guardedDb(Membership)
      .findOne(
        tenantQuery(input.organizationId, { userId: input.userId }, {}, false),
      )
      .session(session);
    if (existing) return false;
    const changed = await guardedDb(Invitation).updateOne(
      tenantQuery(
        input.organizationId,
        { _id: invitation._id, state: 'pending', tokenHmac: input.tokenHmac },
        { expiresAt: { $gt: now } },
        false,
      ),
      { $set: { state: 'accepted', acceptedAt: now } },
      { session },
    );
    if (changed.modifiedCount !== 1) return false;
    const [created] = await Membership.create(
      [
        {
          organizationId: input.organizationId,
          userId: input.userId,
          roleId: role._id,
          status: 'active',
          joinedAt: now,
          isOwner: false,
          departmentId: department?._id ?? null,
        },
      ],
      { session },
    );
    if (team && created) {
      const added = await guardedDb(Team).updateOne(
        tenantQuery(
          input.organizationId,
          { _id: team._id },
          { memberIds: { $ne: created._id } },
        ),
        { $addToSet: { memberIds: created._id } },
        { session },
      );
      if (added.modifiedCount !== 1) throw denied();
    }
    await guardedDb(LookupRoute).updateOne(
      {
        kind: 'invitation',
        tokenPrefix: invitation.tokenPrefix,
        state: 'active',
      },
      { $set: { state: 'inactive' } },
      { session },
    );
    await guardedDb(Session).updateOne(
      {
        _id: input.sessionId,
        userId: input.userId,
        activeOrganizationId: null,
        revokedAt: null,
      },
      { $set: { activeOrganizationId: input.organizationId } },
      { session },
    );
    await audit(
      session,
      input.organizationId,
      input.userId,
      'invitation.accepted',
      invitation._id,
      input.requestId,
    );
    return true;
  });
}
export async function setMemberState(
  organizationId: Id,
  actorId: Id,
  memberId: Id,
  status: 'active' | 'deactivated',
  requestId: string,
) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const member = await guardedDb(Membership)
      .findOne(tenantQuery(organizationId, { _id: memberId }, {}, false))
      .session(session);
    if (!member) throw new NotFoundError();
    if (member.isOwner || String(member.userId) === String(actorId))
      throw denied();
    await checkMemberWriteScope(organizationId, actorId, member, session);
    if (member.status === status) return member;
    const changed = await guardedDb(Membership).updateOne(
      tenantQuery(
        organizationId,
        { _id: memberId, status: member.status, isOwner: false },
        {},
        false,
      ),
      { $set: { status }, $inc: { authorityVersion: 1 } },
      { session },
    );
    if (changed.modifiedCount !== 1) throw denied();
    if (status === 'deactivated') {
      await clearAssignments(
        organizationId,
        actorId,
        memberId,
        session,
        requestId,
      );
      await guardedDb(Session).updateMany(
        { userId: member.userId, activeOrganizationId: organizationId },
        { $set: { activeOrganizationId: null } },
        { session },
      );
    }
    await AuthNotification.create(
      [
        {
          userId: member.userId,
          template:
            status === 'active'
              ? 'membership-reactivated'
              : 'membership-deactivated',
          nextCheckAt: new Date(),
        },
      ],
      { session },
    );
    await audit(
      session,
      organizationId,
      actorId,
      status === 'active' ? 'membership.reactivated' : 'membership.deactivated',
      memberId,
      requestId,
    );
    return member;
  });
}
export async function changeMemberRole(
  organizationId: Id,
  actorId: Id,
  memberId: Id,
  roleId: Id,
  requestId: string,
) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const member = await guardedDb(Membership)
      .findOne(tenantQuery(organizationId, { _id: memberId }, {}, false))
      .session(session);
    const role = await guardedDb(Role)
      .findOne(tenantQuery(organizationId, { _id: roleId }))
      .session(session);
    if (!member || !role) throw new NotFoundError();
    if (
      member.isOwner ||
      role.builtInKey === 'Owner' ||
      String(member.userId) === String(actorId)
    )
      throw denied();
    const actor = await checkMemberWriteScope(
      organizationId,
      actorId,
      member,
      session,
    );
    assertRoleGrant(
      {
        organizationId,
        userId: actorId,
        membership: actor.membership,
        role: actor.role,
      },
      role.rank,
      grantsFor(role),
    );
    const changed = await guardedDb(Membership).updateOne(
      tenantQuery(
        organizationId,
        { _id: memberId, isOwner: false, roleId: member.roleId },
        {},
        false,
      ),
      { $set: { roleId }, $inc: { authorityVersion: 1 } },
      { session },
    );
    if (changed.modifiedCount !== 1) throw denied();
    await AuthNotification.create(
      [
        {
          userId: member.userId,
          template: 'membership-role-changed',
          nextCheckAt: new Date(),
        },
      ],
      { session },
    );
    await audit(
      session,
      organizationId,
      actorId,
      'membership.role_changed',
      memberId,
      requestId,
    );
    return member;
  });
}
export async function leaveOrganization(
  organizationId: Id,
  userId: Id,
  requestId: string,
) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const member = await guardedDb(Membership)
      .findOne(
        tenantQuery(organizationId, { userId, status: 'active' }, {}, false),
      )
      .session(session);
    if (!member) throw new NotFoundError();
    if (member.isOwner) throw denied();
    const changed = await guardedDb(Membership).updateOne(
      tenantQuery(
        organizationId,
        { _id: member._id, status: 'active', isOwner: false },
        {},
        false,
      ),
      { $set: { status: 'deactivated' }, $inc: { authorityVersion: 1 } },
      { session },
    );
    if (changed.modifiedCount !== 1) throw denied();
    await clearAssignments(
      organizationId,
      userId,
      member._id,
      session,
      requestId,
    );
    await guardedDb(Session).updateMany(
      { userId, activeOrganizationId: organizationId },
      { $set: { activeOrganizationId: null } },
      { session },
    );
    await audit(
      session,
      organizationId,
      userId,
      'membership.left',
      member._id,
      requestId,
    );
  });
}
export async function createTransfer(
  organizationId: Id,
  initiatorId: Id,
  targetId: Id,
  requestId: string,
) {
  await connectToDatabase();
  try {
    return await mongoose.connection.transaction(async (session) => {
      const expired = await guardedDb(OwnershipTransfer)
        .find(
          tenantQuery(
            organizationId,
            { state: 'pending' },
            { expiresAt: { $lte: new Date() } },
            false,
          ),
        )
        .session(session);
      for (const prior of expired) {
        const changed = await guardedDb(OwnershipTransfer).updateOne(
          tenantQuery(
            organizationId,
            { _id: prior._id, state: 'pending' },
            {},
            false,
          ),
          { $set: { state: 'expired' } },
          { session },
        );
        if (changed.modifiedCount === 1)
          await audit(
            session,
            organizationId,
            prior.initiatorId,
            'ownership_transfer.expired',
            prior._id,
            requestId,
          );
      }
      const [row] = await OwnershipTransfer.create(
        [
          {
            organizationId,
            initiatorId,
            targetId,
            state: 'pending',
            expiresAt: new Date(Date.now() + 48 * 3600000),
          },
        ],
        { session },
      );
      await audit(
        session,
        organizationId,
        initiatorId,
        'ownership_transfer.initiated',
        row!._id,
        requestId,
      );
      return row!;
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(409, 'TRANSFER_PENDING', 'Transfer already pending');
    throw error;
  }
}
export async function transferById(organizationId: Id, transferId: Id) {
  await connectToDatabase();
  const transfer = await guardedDb(OwnershipTransfer).findOne(
    tenantQuery(organizationId, { _id: transferId }, {}, false),
  );
  if (!transfer) throw new NotFoundError();
  return transfer;
}
export async function finishTransfer(
  organizationId: Id,
  transferId: Id,
  actorId: Id,
  state: 'cancelled' | 'declined' | 'accepted',
  requestId: string,
) {
  await connectToDatabase();
  return mongoose.connection.transaction(async (session) => {
    const transfer = await guardedDb(OwnershipTransfer)
      .findOne(
        tenantQuery(
          organizationId,
          { _id: transferId, state: 'pending' },
          { expiresAt: { $gt: new Date() } },
          false,
        ),
      )
      .session(session);
    if (!transfer) throw new NotFoundError();
    if (
      state === 'cancelled' &&
      String(transfer.initiatorId) !== String(actorId)
    )
      throw new NotFoundError();
    if (state !== 'cancelled' && String(transfer.targetId) !== String(actorId))
      throw new NotFoundError();
    if (state === 'accepted') {
      const [owner, target, ownerRole, adminRole, initiatorUser, targetUser] =
        await Promise.all([
          guardedDb(Membership)
            .findOne(
              tenantQuery(
                organizationId,
                {
                  userId: transfer.initiatorId,
                  status: 'active',
                  isOwner: true,
                },
                {},
                false,
              ),
            )
            .session(session),
          guardedDb(Membership)
            .findOne(
              tenantQuery(
                organizationId,
                { userId: transfer.targetId, status: 'active', isOwner: false },
                {},
                false,
              ),
            )
            .session(session),
          guardedDb(Role)
            .findOne(tenantQuery(organizationId, { builtInKey: 'Owner' }))
            .session(session),
          guardedDb(Role)
            .findOne(tenantQuery(organizationId, { builtInKey: 'Admin' }))
            .session(session),
          User.findById(transfer.initiatorId).session(session),
          User.findById(transfer.targetId).session(session),
        ]);
      if (
        !owner ||
        !target ||
        !ownerRole ||
        !adminRole ||
        initiatorUser?.status !== 'active' ||
        targetUser?.status !== 'active'
      )
        throw denied();
      const cleared = await guardedDb(Membership).updateOne(
        tenantQuery(
          organizationId,
          { _id: owner._id, isOwner: true, status: 'active' },
          {},
          false,
        ),
        { $set: { isOwner: false, roleId: adminRole._id } },
        { session },
      );
      if (cleared.modifiedCount !== 1) throw denied();
      const set = await guardedDb(Membership).updateOne(
        tenantQuery(
          organizationId,
          { _id: target._id, isOwner: false, status: 'active' },
          {},
          false,
        ),
        { $set: { isOwner: true, roleId: ownerRole._id } },
        { session },
      );
      if (set.modifiedCount !== 1) throw denied();
      const changedOrg = await guardedDb(Organization).updateOne(
        { _id: organizationId, ownerId: transfer.initiatorId },
        { $set: { ownerId: transfer.targetId } },
        { session },
      );
      if (changedOrg.modifiedCount !== 1) throw denied();
      await AuthNotification.create(
        [
          {
            userId: transfer.initiatorId,
            template: 'ownership-transfer',
            nextCheckAt: new Date(),
          },
          {
            userId: transfer.targetId,
            template: 'ownership-transfer',
            nextCheckAt: new Date(),
          },
        ],
        { session, ordered: true },
      );
    }
    const updated = await guardedDb(OwnershipTransfer).updateOne(
      tenantQuery(
        organizationId,
        { _id: transferId, state: 'pending' },
        {},
        false,
      ),
      { $set: { state } },
      { session },
    );
    if (updated.modifiedCount !== 1) throw denied();
    await audit(
      session,
      organizationId,
      actorId,
      `ownership_transfer.${state}`,
      transferId,
      requestId,
    );
    return transfer;
  });
}

export async function deliverNotice(
  userId: Id,
  template: string,
  subject: string,
  text: string,
) {
  await connectToDatabase();
  const notice = await guardedDb(AuthNotification)
    .findOne({
      userId,
      template,
      state: 'pending',
    })
    .sort({ _id: -1 });
  const user = await User.findById(userId);
  if (!notice || !user) return;
  try {
    await getMailer().send({
      to: decrypt('email', user.emailEncrypted),
      subject,
      text,
    });
    await guardedDb(AuthNotification).updateOne(
      { _id: notice._id, state: 'pending' },
      {
        $set: {
          state: 'sent',
          purgeAfter: new Date(Date.now() + 30 * 86400000),
        },
      },
    );
  } catch {
    // Secret-free pending notice remains available for a future retry job.
  }
}

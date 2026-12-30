import mongoose from 'mongoose';
import { guardedDb } from '../../lib/guarded-db.js';
import { connectToDatabase } from '../../lib/db.js';
import { Department, Membership, Team } from './models.js';
import { tenantAggregate, tenantQuery } from './repository.js';
import { AppError } from '../../errors/app-error.js';

type Id = mongoose.Types.ObjectId;
export const scopeCaps = {
  teamsPerOrganization: 200,
  membersPerTeam: 500,
  resolvedAssignments: 100,
  resolvedMemberIds: 5000,
} as const;

export async function resolvedAssignments(
  organizationId: Id,
  memberId: Id,
  session?: mongoose.ClientSession,
) {
  await connectToDatabase();
  const departments = await guardedDb(Department)
    .find(tenantQuery(organizationId, { managerId: memberId }))
    .limit(scopeCaps.resolvedAssignments + 1)
    .session(session ?? null);
  const teams = await guardedDb(Team)
    .find(tenantQuery(organizationId, { leadId: memberId }))
    .limit(scopeCaps.resolvedAssignments + 1)
    .session(session ?? null);
  if (departments.length + teams.length > scopeCaps.resolvedAssignments)
    throw new AppError(
      409,
      'SCOPE_ASSIGNMENT_LIMIT',
      'Scope assignment limit exceeded',
    );
  return { departmentIds: departments.map((row) => row._id), teams };
}

export async function managesMember(
  organizationId: Id,
  actorMemberId: Id,
  target: { _id: Id; departmentId?: Id | null },
  session?: mongoose.ClientSession,
) {
  const { departmentIds, teams } = await resolvedAssignments(
    organizationId,
    actorMemberId,
    session,
  );
  if (
    target.departmentId &&
    departmentIds.some((id) => id.equals(target.departmentId!))
  )
    return true;
  return teams.some((team) =>
    team.memberIds.some((id) => id.equals(target._id)),
  );
}

export async function scopedMemberFilter(
  organizationId: Id,
  actorMemberId: Id,
  session?: mongoose.ClientSession,
) {
  const { departmentIds, teams } = await resolvedAssignments(
    organizationId,
    actorMemberId,
    session,
  );
  return {
    departmentIds,
    teamIds: teams.map((team) => team._id),
    teams,
  };
}

export type MemberScope = Awaited<ReturnType<typeof scopedMemberFilter>>;

export function scopedMembershipStages(
  scope: MemberScope,
): mongoose.PipelineStage[] {
  const departmentMatch = { departmentId: { $in: scope.departmentIds } };
  if (!scope.teamIds.length) return [{ $match: departmentMatch }];
  return [
    {
      $lookup: {
        from: 'teams',
        let: { membershipId: '$_id' },
        pipeline: [
          { $match: { _id: { $in: scope.teamIds }, deletedAt: null } },
          { $match: { $expr: { $in: ['$$membershipId', '$memberIds'] } } },
          { $limit: 1 },
        ],
        as: 'scopeTeams',
      },
    },
    {
      $match: {
        $or: [departmentMatch, { 'scopeTeams.0': { $exists: true } }],
      },
    },
  ];
}

export async function assertScopedMemberCap(
  organizationId: Id,
  scope: MemberScope,
) {
  const counts = await tenantAggregate(
    Membership,
    organizationId,
    [
      { $match: { status: 'active' } },
      ...scopedMembershipStages(scope),
      { $limit: scopeCaps.resolvedMemberIds + 1 },
      { $count: 'total' },
    ],
    false,
  );
  if ((counts[0]?.total ?? 0) > scopeCaps.resolvedMemberIds)
    throw new AppError(409, 'SCOPE_LIST_LIMIT', 'Scope list limit exceeded');
}

export async function managesDepartment(
  organizationId: Id,
  actorMemberId: Id,
  departmentId: Id,
  session?: mongoose.ClientSession,
) {
  const { departmentIds } = await resolvedAssignments(
    organizationId,
    actorMemberId,
    session,
  );
  return departmentIds.some((id) => id.equals(departmentId));
}

export async function leadsTeam(
  organizationId: Id,
  actorMemberId: Id,
  teamId: Id,
  session?: mongoose.ClientSession,
) {
  const { teams } = await resolvedAssignments(
    organizationId,
    actorMemberId,
    session,
  );
  return teams.some((team) => team._id.equals(teamId));
}

export async function activeMember(
  organizationId: Id,
  memberId: Id,
  session?: mongoose.ClientSession,
) {
  await connectToDatabase();
  return guardedDb(Membership)
    .findOne(
      tenantQuery(
        organizationId,
        { _id: memberId, status: 'active' },
        {},
        false,
      ),
    )
    .session(session ?? null);
}

import mongoose from 'mongoose';
import { waitUntil } from '@vercel/functions';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../errors/app-error.js';
import {
  activeKeyVersion,
  constantEqual,
  decrypt,
  emailHmac,
  encrypt,
  newToken,
  purposeTokenHmac,
} from '../../lib/auth-crypto.js';
import { getMailer } from '../../lib/auth-mailer.js';
import { verifyPassword } from '../../lib/auth-password.js';
import { findUserByEmail } from '../auth/service.js';
import { limitBucket, limitUser } from '../../middleware/auth-rate-limit.js';
import {
  authorize,
  assertRoleGrant,
  grantsFor,
  type TenantContext,
} from './access.js';
import * as repo from './people-repository.js';
import { writeTenantDeniedAudit } from './repository.js';
import {
  managesMember,
  scopedMemberFilter,
  managesDepartment,
  leadsTeam,
  resolvedAssignments,
} from './scope-repository.js';
import {
  invitationMessage,
  roleChangeNotice,
  membershipStatusNotice,
  ownershipTransferNotice,
} from './people-mail.js';

type Id = mongoose.Types.ObjectId;
type Principal = {
  user: {
    _id: Id;
    verifiedAt?: Date | null;
    emailEncrypted: { keyVersion: number; value: string };
    passwordHash: string;
    mfaEnabledAt?: Date | null;
  };
  session: {
    _id: Id;
    activeOrganizationId?: Id | null;
    mfaVerifiedAt?: Date | null;
  };
  membership: TenantContext['membership'] | null;
  role: TenantContext['role'] | null;
};
export function tenantContext(principal: Principal): TenantContext {
  if (
    !principal.session.activeOrganizationId ||
    !principal.membership ||
    !principal.role
  )
    throw new NotFoundError();
  return {
    userId: principal.user._id,
    organizationId: principal.session.activeOrganizationId,
    membership: principal.membership,
    role: principal.role,
  };
}
function id(value: string) {
  return new mongoose.Types.ObjectId(value);
}
function generic() {
  return { accepted: true };
}
function sendLater(work: Promise<void>, onFailure?: () => Promise<void>) {
  waitUntil(
    work.catch(async () => {
      try {
        await onFailure?.();
      } catch {
        /* Keep the response generic. */
      }
    }),
  );
}
async function inviteEmail(
  to: string,
  organizationName: string,
  raw: string,
  organizationId: Id,
  invitationId: Id,
  tokenHmac: string,
) {
  await getMailer().send(invitationMessage(to, organizationName, raw));
  await repo.invitationDeliverySuccess(organizationId, invitationId, tokenHmac);
}
function viewMember(
  record: Awaited<ReturnType<typeof repo.memberById>>,
  includeEmail: boolean,
) {
  return {
    id: String(record.membership._id),
    name: record.user.displayName,
    role: record.role.name,
    roleId: String(record.role._id),
    status: record.membership.status,
    ...(includeEmail
      ? { email: decrypt('email', record.user.emailEncrypted) }
      : {}),
  };
}
export async function members(ctx: TenantContext, cursor?: string, limit = 50) {
  const filter = await authorize(ctx, 'members.directory');
  if (Object.keys(filter).length) throw new ForbiddenError();
  const data = await repo.listMembers(
    ctx.organizationId,
    cursor ? id(cursor) : undefined,
    limit,
  );
  const users = new Map(data.users.map((user) => [String(user._id), user]));
  return {
    items: data.page.flatMap((membership) => {
      const user = users.get(String(membership.userId));
      return user
        ? [{ id: String(membership._id), name: user.displayName, avatar: null }]
        : [];
    }),
    nextCursor: data.nextCursor,
  };
}
export async function member(ctx: TenantContext, memberId: string) {
  const row = await repo.memberById(ctx.organizationId, id(memberId));
  await authorize(
    ctx,
    'members.view',
    {
      organizationId: ctx.organizationId,
      visible: true,
      _id: row.membership._id,
      departmentId: row.membership.departmentId,
    },
    async () =>
      managesMember(ctx.organizationId, ctx.membership._id, row.membership),
  );
  return viewMember(row, grantsFor(ctx.role)['members.view'] === 'Y');
}
export async function scopedMembers(
  ctx: TenantContext,
  cursor?: string,
  limit = 50,
) {
  const grant = grantsFor(ctx.role)['members.view'];
  if (!grant) throw new ForbiddenError();
  const memberScope =
    grant === 'S'
      ? await scopedMemberFilter(ctx.organizationId, ctx.membership._id)
      : undefined;
  const filter = grant === 'O' ? { userId: ctx.userId } : {};
  const data = await repo.listMembers(
    ctx.organizationId,
    cursor ? id(cursor) : undefined,
    limit,
    filter,
    memberScope,
  );
  const users = new Map(data.users.map((user) => [String(user._id), user]));
  const roles = new Map(data.roles.map((role) => [String(role._id), role]));
  return {
    items: data.page.flatMap((membership) => {
      const user = users.get(String(membership.userId)),
        role = roles.get(String(membership.roleId));
      return user && role
        ? [viewMember({ membership, user, role }, grant === 'Y')]
        : [];
    }),
    nextCursor: data.nextCursor,
  };
}
async function actorCanManage(
  ctx: TenantContext,
  targetRank: number,
  targetId: Id,
  assignment?: { departmentId?: Id | null; teamId?: Id | null },
  targetMember?: { _id: Id; departmentId?: Id | null },
) {
  await authorize(
    ctx,
    'members.invite_and_deactivate',
    {
      organizationId: ctx.organizationId,
      visible: true,
      _id: targetId,
    },
    async () => {
      if (targetMember)
        return managesMember(
          ctx.organizationId,
          ctx.membership._id,
          targetMember,
        );
      if (
        assignment?.teamId &&
        (await leadsTeam(
          ctx.organizationId,
          ctx.membership._id,
          assignment.teamId,
        ))
      )
        return true;
      return (
        !!assignment?.departmentId &&
        (await managesDepartment(
          ctx.organizationId,
          ctx.membership._id,
          assignment.departmentId,
        ))
      );
    },
  );
  if (targetRank >= ctx.role.rank) throw new ForbiddenError();
}
async function invitationAssignment(
  ctx: TenantContext,
  departmentId?: string,
  teamId?: string,
) {
  const grant = grantsFor(ctx.role)['members.invite_and_deactivate'];
  if (grant === 'S' && !departmentId && !teamId) throw new NotFoundError();
  const assignment = await repo.resolveInvitationAssignment(
    ctx.organizationId,
    departmentId ? id(departmentId) : undefined,
    teamId ? id(teamId) : undefined,
  );
  if (
    grant === 'S' &&
    !(
      assignment.teamId &&
      (await leadsTeam(
        ctx.organizationId,
        ctx.membership._id,
        assignment.teamId,
      ))
    ) &&
    !(
      assignment.departmentId &&
      (await managesDepartment(
        ctx.organizationId,
        ctx.membership._id,
        assignment.departmentId,
      ))
    )
  )
    throw new NotFoundError();
  return assignment;
}
export async function invite(
  ctx: TenantContext,
  input: {
    email: string;
    roleId: string;
    departmentId?: string;
    teamId?: string;
  },
  requestId: string,
  ip: string,
) {
  await limitUser(String(ctx.userId), 'invitation-create', ip);
  const organization = await repo.getOrganizationForPeople(ctx.organizationId);
  const role = await repo.getPeopleRole(ctx.organizationId, id(input.roleId));
  if (role.builtInKey === 'Owner') throw new ForbiddenError();
  const assignment = await invitationAssignment(
    ctx,
    input.departmentId,
    input.teamId,
  );
  await actorCanManage(ctx, role.rank, role._id, assignment);
  assertRoleGrant(ctx, role.rank, grantsFor(role));
  await limitBucket(
    'invitation-org-day',
    String(ctx.organizationId),
    Date.now() - organization.createdAt.getTime() < 7 * 86400000 ? 5 : 20,
    86400,
  );
  const normalized = input.email.trim().toLowerCase();
  await limitBucket('invitation-recipient-day', normalized, 10, 86400);
  const existingUser = await findUserByEmail(normalized);
  if (
    existingUser &&
    (await repo.memberByUser(ctx.organizationId, existingUser._id))
  )
    throw new AppError(409, 'MEMBERSHIP_EXISTS', 'Membership already exists');
  const raw = newToken();
  const invitation = await repo.createInvitation({
    organizationId: ctx.organizationId,
    inviterId: ctx.userId,
    emailLookupHmac: emailHmac(normalized),
    emailEncrypted: encrypt('invitation-email', normalized),
    roleId: role._id,
    departmentId: assignment.departmentId ?? undefined,
    teamId: assignment.teamId ?? undefined,
    tokenPrefix: raw.slice(0, 16),
    tokenHmac: purposeTokenHmac(raw, 'invitation'),
    keyVersion: activeKeyVersion(),
    requestId,
  });
  sendLater(
    inviteEmail(
      normalized,
      organization.name,
      raw,
      ctx.organizationId,
      invitation._id,
      invitation.tokenHmac,
    ),
    () =>
      repo.invitationDeliveryFailure(
        ctx.organizationId,
        ctx.userId,
        invitation._id,
        invitation.tokenHmac,
        requestId,
      ),
  );
  return { ...generic(), invitationId: String(invitation._id) };
}
export async function invitations(
  ctx: TenantContext,
  cursor?: string,
  limit = 50,
) {
  if (!grantsFor(ctx.role)['members.invite_and_deactivate'])
    throw new ForbiddenError();
  const grant = grantsFor(ctx.role)['members.invite_and_deactivate'];
  const assignments =
    grant === 'S'
      ? await resolvedAssignments(ctx.organizationId, ctx.membership._id)
      : null;
  const scopeFilter = assignments
    ? {
        $or: [
          { departmentId: { $in: assignments.departmentIds } },
          { teamId: { $in: assignments.teams.map((team) => team._id) } },
        ],
      }
    : {};
  const result = await repo.listInvitations(
    ctx.organizationId,
    cursor ? id(cursor) : undefined,
    limit,
    scopeFilter,
  );
  return {
    items: result.items.map((row) => ({
      id: String(row._id),
      roleId: String(row.roleId),
      state: row.state,
      deliveryStatus: row.deliveryStatus,
      lastDeliveryAttemptAt: row.lastDeliveryAttemptAt?.toISOString() ?? null,
      expiresAt: row.expiresAt.toISOString(),
    })),
    nextCursor: result.nextCursor,
  };
}
export async function resend(
  ctx: TenantContext,
  invitationId: string,
  requestId: string,
  ip: string,
) {
  await limitUser(String(ctx.userId), 'invitation-resend', ip);
  const row = await repo.invitationById(ctx.organizationId, id(invitationId));
  if (row.expiresAt <= new Date()) {
    await repo.changeInvitationState(
      ctx.organizationId,
      row._id,
      ctx.userId,
      'expired',
      requestId,
    );
    return generic();
  }
  const role = await repo.getPeopleRole(ctx.organizationId, row.roleId);
  await actorCanManage(
    ctx,
    role.rank,
    row._id,
    await invitationAssignment(
      ctx,
      row.departmentId ? String(row.departmentId) : undefined,
      row.teamId ? String(row.teamId) : undefined,
    ),
  );
  const raw = newToken();
  const updated = await repo.resendInvitation(
    ctx.organizationId,
    row._id,
    ctx.userId,
    raw.slice(0, 16),
    purposeTokenHmac(raw, 'invitation'),
    activeKeyVersion(),
    requestId,
  );
  if (updated) {
    const organization = await repo.getOrganizationForPeople(
      ctx.organizationId,
    );
    sendLater(
      inviteEmail(
        decrypt('invitation-email', updated.emailEncrypted!),
        organization.name,
        raw,
        ctx.organizationId,
        updated._id,
        updated.tokenHmac,
      ),
      () =>
        repo.invitationDeliveryFailure(
          ctx.organizationId,
          ctx.userId,
          updated._id,
          updated.tokenHmac,
          requestId,
        ),
    );
  }
  return generic();
}
export async function revoke(
  ctx: TenantContext,
  invitationId: string,
  requestId: string,
  ip: string,
) {
  await limitUser(String(ctx.userId), 'invitation-revoke', ip);
  const row = await repo.invitationById(ctx.organizationId, id(invitationId));
  if (row.expiresAt <= new Date()) {
    await repo.changeInvitationState(
      ctx.organizationId,
      row._id,
      ctx.userId,
      'expired',
      requestId,
    );
    return generic();
  }
  const role = await repo.getPeopleRole(ctx.organizationId, row.roleId);
  await actorCanManage(
    ctx,
    role.rank,
    row._id,
    await invitationAssignment(
      ctx,
      row.departmentId ? String(row.departmentId) : undefined,
      row.teamId ? String(row.teamId) : undefined,
    ),
  );
  await repo.changeInvitationState(
    ctx.organizationId,
    row._id,
    ctx.userId,
    'revoked',
    requestId,
  );
  return generic();
}
export async function accept(
  principal: Principal,
  raw: string,
  requestId: string,
  ip: string,
) {
  await limitUser(String(principal.user._id), 'invitation-accept', ip);
  await limitBucket('invitation-accept-ip', ip, 20, 600);
  if (!principal.user.verifiedAt) return generic();
  const route = await repo.routeInvitation(raw.slice(0, 16));
  if (!route) return generic();
  const invitation = await repo
    .invitationById(route.organizationId, route.targetId)
    .catch(() => null);
  if (!invitation) return generic();
  if (invitation.expiresAt <= new Date()) {
    await repo.changeInvitationState(
      route.organizationId,
      invitation._id,
      invitation.inviterId,
      'expired',
      requestId,
    );
    return generic();
  }
  const expected = purposeTokenHmac(raw, 'invitation', invitation.keyVersion);
  if (!constantEqual(invitation.tokenHmac, expected)) return generic();
  const actualEmail = decrypt('email', principal.user.emailEncrypted)
    .trim()
    .toLowerCase();
  const invitedEmail = decrypt('invitation-email', invitation.emailEncrypted!)
    .trim()
    .toLowerCase();
  if (actualEmail !== invitedEmail) return generic();
  try {
    await repo.acceptInvitation({
      organizationId: route.organizationId,
      invitationId: invitation._id,
      tokenHmac: expected,
      userId: principal.user._id,
      sessionId: principal.session._id,
      requestId,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === 'TEAM_MEMBER_LIMIT') {
      try {
        await writeTenantDeniedAudit(
          route.organizationId,
          principal.user._id,
          'team.member_limit_reached',
          invitation._id,
          requestId,
        );
      } catch {
        throw new AppError(503, 'AUDIT_UNAVAILABLE', 'Audit unavailable');
      }
      throw error;
    }
    if (error instanceof AppError && error.statusCode === 409) return generic();
    if ([11000, 112, 251].includes((error as { code?: number }).code ?? -1))
      return generic();
    throw error;
  }
  return generic();
}
async function deniedAudit(
  ctx: TenantContext,
  memberId: Id,
  requestId: string,
  work: () => Promise<unknown>,
) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof AppError)
      await repo.denialAudit(
        ctx.organizationId,
        ctx.userId,
        memberId,
        requestId,
      );
    throw error;
  }
}
export async function roleChange(
  ctx: TenantContext,
  memberId: string,
  roleId: string,
  requestId: string,
  ip: string,
) {
  await limitUser(String(ctx.userId), 'membership-role', ip);
  const target = await repo.memberById(ctx.organizationId, id(memberId));
  const role = await repo.getPeopleRole(ctx.organizationId, id(roleId));
  return deniedAudit(ctx, target.membership._id, requestId, async () => {
    if (
      target.membership.isOwner ||
      String(target.membership.userId) === String(ctx.userId) ||
      role.builtInKey === 'Owner'
    )
      throw new ForbiddenError();
    await actorCanManage(
      ctx,
      Math.max(target.role.rank, role.rank),
      target.membership._id,
      undefined,
      target.membership,
    );
    assertRoleGrant(ctx, role.rank, grantsFor(role));
    await repo.changeMemberRole(
      ctx.organizationId,
      ctx.userId,
      target.membership._id,
      role._id,
      requestId,
    );
    sendLater(
      repo.deliverNotice(
        target.membership.userId,
        roleChangeNotice.template,
        roleChangeNotice.subject,
        roleChangeNotice.text,
      ),
    );
    return { changed: true };
  });
}
export async function memberState(
  ctx: TenantContext,
  memberId: string,
  status: 'active' | 'deactivated',
  requestId: string,
  ip: string,
) {
  await limitUser(String(ctx.userId), `membership-${status}`, ip);
  const target = await repo.memberById(ctx.organizationId, id(memberId));
  return deniedAudit(ctx, target.membership._id, requestId, async () => {
    if (
      String(target.membership.userId) === String(ctx.userId) ||
      target.membership.isOwner
    )
      throw new ForbiddenError();
    await actorCanManage(
      ctx,
      target.role.rank,
      target.membership._id,
      undefined,
      target.membership,
    );
    await repo.setMemberState(
      ctx.organizationId,
      ctx.userId,
      target.membership._id,
      status,
      requestId,
    );
    const notice = membershipStatusNotice(status);
    sendLater(
      repo.deliverNotice(
        target.membership.userId,
        notice.template,
        notice.subject,
        notice.text,
      ),
    );
    return { changed: true };
  });
}
export async function leave(ctx: TenantContext, requestId: string, ip: string) {
  await limitUser(String(ctx.userId), 'membership-leave', ip);
  return deniedAudit(ctx, ctx.membership._id, requestId, async () => {
    if (
      ctx.membership.status !== 'active' ||
      (ctx.membership as TenantContext['membership'] & { isOwner?: boolean })
        .isOwner
    )
      throw new ForbiddenError();
    await repo.leaveOrganization(ctx.organizationId, ctx.userId, requestId);
    return { left: true };
  });
}
function stepUp(principal: Principal) {
  if (!principal.user.mfaEnabledAt) return;
  const verified = principal.session.mfaVerifiedAt;
  if (
    !verified ||
    verified.getTime() > Date.now() ||
    Date.now() - verified.getTime() > 300000
  )
    throw new AppError(403, 'MFA_STEP_UP_REQUIRED', 'Recent MFA required');
}
async function password(principal: Principal, value: string) {
  if (!(await verifyPassword(principal.user.passwordHash, value)))
    throw new UnauthorizedError();
  stepUp(principal);
}
export async function startTransfer(
  principal: Principal,
  ctx: TenantContext,
  memberId: string,
  passwordInput: string,
  requestId: string,
  ip: string,
) {
  await limitUser(String(ctx.userId), 'ownership-initiate', ip);
  if (
    !(ctx.membership as TenantContext['membership'] & { isOwner?: boolean })
      .isOwner
  )
    throw new ForbiddenError();
  await password(principal, passwordInput);
  const target = await repo.memberById(ctx.organizationId, id(memberId));
  if (
    target.membership.status !== 'active' ||
    target.user.status !== 'active' ||
    target.membership.isOwner ||
    String(target.membership.userId) === String(ctx.userId)
  )
    throw new ForbiddenError();
  const transfer = await repo.createTransfer(
    ctx.organizationId,
    ctx.userId,
    target.membership.userId,
    requestId,
  );
  return {
    id: String(transfer._id),
    expiresAt: transfer.expiresAt.toISOString(),
  };
}
export async function finishTransfer(
  principal: Principal,
  ctx: TenantContext,
  transferId: string,
  state: 'accepted' | 'cancelled' | 'declined',
  requestId: string,
  ip: string,
  passwordInput?: string,
) {
  await limitUser(String(ctx.userId), `ownership-${state}`, ip);
  const transfer = await repo.transferById(ctx.organizationId, id(transferId));
  if (state === 'accepted') {
    if (!passwordInput) throw new UnauthorizedError();
    await password(principal, passwordInput);
  }
  await repo.finishTransfer(
    ctx.organizationId,
    transfer._id,
    ctx.userId,
    state,
    requestId,
  );
  if (state === 'accepted') {
    for (const userId of [transfer.initiatorId, transfer.targetId])
      sendLater(
        repo.deliverNotice(
          userId,
          ownershipTransferNotice.template,
          ownershipTransferNotice.subject,
          ownershipTransferNotice.text,
        ),
      );
  }
  return { state };
}

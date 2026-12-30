import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import { clientIp } from '../../lib/client-ip.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { limitUser } from '../../middleware/auth-rate-limit.js';
import { tenantContext } from './people-service.js';
import * as repo from './structure-repository.js';

const oid = (value: string) => new mongoose.Types.ObjectId(value);
const context = (response: Response) => tenantContext(response.locals.auth);
const params = (response: Response) =>
  response.locals.params as Record<string, string>;
const query = (response: Response) =>
  response.locals.query as { cursor?: string; limit: number };
const send = (response: Response, data: unknown, status = 200) =>
  response.status(status).json({ data, meta: null, error: null });
const requestId = (response: Response) =>
  String(response.locals.requestId ?? 'unknown');
async function limited(request: Request, response: Response, key: string) {
  await limitUser(String(context(response).userId), key, clientIp(request));
}
const viewDepartment = (row: Awaited<ReturnType<typeof repo.department>>) => ({
  id: String(row._id),
  name: row.name,
  managerId: row.managerId ? String(row.managerId) : null,
});
const viewTeam = (row: Awaited<ReturnType<typeof repo.team>>) => ({
  id: String(row._id),
  departmentId: String(row.departmentId),
  name: row.name,
  leadId: row.leadId ? String(row.leadId) : null,
  memberIds: row.memberIds.map(String),
});
const viewLeave = (row: Awaited<ReturnType<typeof repo.createLeave>>) => ({
  id: String(row._id),
  userId: String(row.userId),
  startDate: row.startDate,
  endDate: row.endDate,
  timezone: row.timezone,
  status: row.status,
});

export async function departments(_request: Request, response: Response) {
  const ctx = context(response),
    q = query(response);
  const result = await repo.listDepartments(
    ctx,
    q.cursor
      ? oid(decodeCursor(q.cursor, 'departments', ctx.organizationId))
      : undefined,
    q.limit,
  );
  send(response, {
    items: result.items.map(viewDepartment),
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'departments', ctx.organizationId)
      : null,
  });
}
export async function department(_request: Request, response: Response) {
  send(response, {
    department: viewDepartment(
      await repo.department(
        context(response),
        oid(params(response).departmentId!),
      ),
    ),
  });
}
export async function createDepartment(request: Request, response: Response) {
  await limited(request, response, 'department-create');
  send(
    response,
    {
      department: viewDepartment(
        await repo.createDepartment(
          context(response),
          request.body,
          requestId(response),
        ),
      ),
    },
    201,
  );
}
export async function updateDepartment(request: Request, response: Response) {
  await limited(request, response, 'department-update');
  send(response, {
    department: viewDepartment(
      await repo.updateDepartment(
        context(response),
        oid(params(response).departmentId!),
        request.body,
        requestId(response),
      ),
    ),
  });
}
export async function deleteDepartment(request: Request, response: Response) {
  await limited(request, response, 'department-delete');
  send(
    response,
    await repo.deleteDepartment(
      context(response),
      oid(params(response).departmentId!),
      requestId(response),
    ),
  );
}

export async function teams(_request: Request, response: Response) {
  const ctx = context(response),
    q = query(response);
  const result = await repo.listTeams(
    ctx,
    q.cursor
      ? oid(decodeCursor(q.cursor, 'teams', ctx.organizationId))
      : undefined,
    q.limit,
  );
  send(response, {
    items: result.items.map(viewTeam),
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'teams', ctx.organizationId)
      : null,
  });
}
export async function team(_request: Request, response: Response) {
  send(response, {
    team: viewTeam(
      await repo.team(context(response), oid(params(response).teamId!)),
    ),
  });
}
export async function createTeam(request: Request, response: Response) {
  await limited(request, response, 'team-create');
  send(
    response,
    {
      team: viewTeam(
        await repo.createTeam(
          context(response),
          request.body,
          requestId(response),
        ),
      ),
    },
    201,
  );
}
export async function updateTeam(request: Request, response: Response) {
  await limited(request, response, 'team-update');
  send(response, {
    team: viewTeam(
      await repo.updateTeam(
        context(response),
        oid(params(response).teamId!),
        request.body,
        requestId(response),
      ),
    ),
  });
}
export async function deleteTeam(request: Request, response: Response) {
  await limited(request, response, 'team-delete');
  send(
    response,
    await repo.deleteTeam(
      context(response),
      oid(params(response).teamId!),
      requestId(response),
    ),
  );
}
export async function addTeamMember(request: Request, response: Response) {
  await limited(request, response, 'team-member-add');
  send(
    response,
    await repo.changeTeamMember(
      context(response),
      oid(params(response).teamId!),
      oid(request.body.memberId),
      true,
      requestId(response),
    ),
  );
}
export async function removeTeamMember(request: Request, response: Response) {
  await limited(request, response, 'team-member-remove');
  send(
    response,
    await repo.changeTeamMember(
      context(response),
      oid(params(response).teamId!),
      oid(params(response).memberId!),
      false,
      requestId(response),
    ),
  );
}
export async function changeDepartment(request: Request, response: Response) {
  await limited(request, response, 'membership-department');
  send(
    response,
    await repo.changeDepartmentMembership(
      context(response),
      oid(params(response).memberId!),
      request.body.departmentId ? oid(request.body.departmentId) : null,
      requestId(response),
    ),
  );
}

export async function profile(_request: Request, response: Response) {
  send(response, { profile: await repo.profile(context(response)) });
}
export async function updateProfile(request: Request, response: Response) {
  await limited(request, response, 'profile-update');
  await repo.updateProfile(
    context(response),
    request.body,
    requestId(response),
  );
  send(response, { profile: await repo.profile(context(response)) });
}
export async function createLeave(request: Request, response: Response) {
  await limited(request, response, 'leave-create');
  const ctx = context(response),
    profile = await repo.profile(ctx);
  send(
    response,
    {
      leave: viewLeave(
        await repo.createLeave(
          ctx,
          request.body,
          profile.timezone,
          requestId(response),
        ),
      ),
    },
    201,
  );
}
export async function leaveMine(_request: Request, response: Response) {
  const ctx = context(response),
    q = query(response);
  const result = await repo.listLeave(
    ctx,
    'mine',
    q.cursor
      ? oid(decodeCursor(q.cursor, 'leave-mine', ctx.organizationId))
      : undefined,
    q.limit,
  );
  send(response, {
    items: result.items.map(viewLeave),
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'leave-mine', ctx.organizationId)
      : null,
  });
}
export async function leavePending(_request: Request, response: Response) {
  const ctx = context(response),
    q = query(response);
  const result = await repo.listLeave(
    ctx,
    'pending',
    q.cursor
      ? oid(decodeCursor(q.cursor, 'leave-pending', ctx.organizationId))
      : undefined,
    q.limit,
  );
  send(response, {
    items: result.items.map(viewLeave),
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'leave-pending', ctx.organizationId)
      : null,
  });
}
export async function decideLeave(request: Request, response: Response) {
  await limited(request, response, 'leave-decision');
  send(
    response,
    await repo.decideLeave(
      context(response),
      oid(params(response).leaveId!),
      request.path.endsWith('/approve')
        ? 'approved'
        : request.path.endsWith('/reject')
          ? 'rejected'
          : 'cancelled',
      requestId(response),
    ),
  );
}

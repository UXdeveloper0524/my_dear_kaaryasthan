import type { Request, Response } from 'express';
import { clientIp } from '../../lib/client-ip.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import * as service from './people-service.js';

function principal(response: Response) {
  return response.locals.auth as Parameters<typeof service.tenantContext>[0];
}
function context(response: Response) {
  return service.tenantContext(principal(response));
}
function params(response: Response) {
  return response.locals.params as Record<string, string>;
}
function query(response: Response) {
  return response.locals.query as { cursor?: string; limit: number };
}
function requestId(response: Response) {
  return String(response.locals.requestId ?? 'unknown');
}
function send(response: Response, data: unknown, status = 200) {
  response.status(status).json({ data, meta: null, error: null });
}
function ip(request: Request) {
  return clientIp(request);
}

export async function listMembers(_request: Request, response: Response) {
  const ctx = context(response);
  const cursor = query(response).cursor;
  const result = await service.members(
    ctx,
    cursor
      ? decodeCursor(cursor, 'memberships', ctx.organizationId)
      : undefined,
    query(response).limit,
  );
  send(response, {
    ...result,
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'memberships', ctx.organizationId)
      : null,
  });
}
export async function getMember(_request: Request, response: Response) {
  send(response, {
    member: await service.member(context(response), params(response).memberId!),
  });
}
export async function listScopedMembers(_request: Request, response: Response) {
  const ctx = context(response),
    cursor = query(response).cursor;
  const result = await service.scopedMembers(
    ctx,
    cursor
      ? decodeCursor(cursor, 'members-scoped', ctx.organizationId)
      : undefined,
    query(response).limit,
  );
  send(response, {
    ...result,
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'members-scoped', ctx.organizationId)
      : null,
  });
}
export async function changeRole(request: Request, response: Response) {
  send(
    response,
    await service.roleChange(
      context(response),
      params(response).memberId!,
      request.body.roleId,
      requestId(response),
      ip(request),
    ),
  );
}
export async function deactivate(request: Request, response: Response) {
  send(
    response,
    await service.memberState(
      context(response),
      params(response).memberId!,
      'deactivated',
      requestId(response),
      ip(request),
    ),
  );
}
export async function reactivate(request: Request, response: Response) {
  send(
    response,
    await service.memberState(
      context(response),
      params(response).memberId!,
      'active',
      requestId(response),
      ip(request),
    ),
  );
}
export async function leave(request: Request, response: Response) {
  send(
    response,
    await service.leave(context(response), requestId(response), ip(request)),
  );
}
export async function listInvitations(_request: Request, response: Response) {
  const ctx = context(response);
  const cursor = query(response).cursor;
  const result = await service.invitations(
    ctx,
    cursor
      ? decodeCursor(cursor, 'invitations', ctx.organizationId)
      : undefined,
    query(response).limit,
  );
  send(response, {
    ...result,
    nextCursor: result.nextCursor
      ? encodeCursor(result.nextCursor, 'invitations', ctx.organizationId)
      : null,
  });
}
export async function createInvitation(request: Request, response: Response) {
  send(
    response,
    await service.invite(
      context(response),
      request.body,
      requestId(response),
      ip(request),
    ),
    202,
  );
}
export async function resendInvitation(request: Request, response: Response) {
  send(
    response,
    await service.resend(
      context(response),
      params(response).invitationId!,
      requestId(response),
      ip(request),
    ),
    202,
  );
}
export async function revokeInvitation(request: Request, response: Response) {
  send(
    response,
    await service.revoke(
      context(response),
      params(response).invitationId!,
      requestId(response),
      ip(request),
    ),
    202,
  );
}
export async function acceptInvitation(request: Request, response: Response) {
  send(
    response,
    await service.accept(
      principal(response),
      request.body.token,
      requestId(response),
      ip(request),
    ),
    202,
  );
}
export async function startTransfer(request: Request, response: Response) {
  send(
    response,
    await service.startTransfer(
      principal(response),
      context(response),
      request.body.memberId,
      request.body.password,
      requestId(response),
      ip(request),
    ),
    201,
  );
}
export async function acceptTransfer(request: Request, response: Response) {
  send(
    response,
    await service.finishTransfer(
      principal(response),
      context(response),
      params(response).transferId!,
      'accepted',
      requestId(response),
      ip(request),
      request.body.password,
    ),
  );
}
export async function cancelTransfer(request: Request, response: Response) {
  send(
    response,
    await service.finishTransfer(
      principal(response),
      context(response),
      params(response).transferId!,
      'cancelled',
      requestId(response),
      ip(request),
    ),
  );
}
export async function declineTransfer(request: Request, response: Response) {
  send(
    response,
    await service.finishTransfer(
      principal(response),
      context(response),
      params(response).transferId!,
      'declined',
      requestId(response),
      ip(request),
    ),
  );
}

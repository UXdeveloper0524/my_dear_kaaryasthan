import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import {
  AppError,
  NotFoundError,
  ValidationError,
} from '../errors/app-error.js';
import { logger } from '../lib/logger.js';
import { writeTenantDeniedAudit } from '../modules/tenant/repository.js';

const capEvents: Record<string, string> = {
  TEAM_LIMIT: 'team.limit_reached',
  TEAM_MEMBER_LIMIT: 'team.member_limit_reached',
  SCOPE_ASSIGNMENT_LIMIT: 'scope.assignment_limit_reached',
  SCOPE_LIST_LIMIT: 'scope.member_limit_reached',
};

export const notFound: RequestHandler = (_request, _response, next) => {
  next(new NotFoundError());
};

export const errorHandler: ErrorRequestHandler = async (
  error: unknown,
  request,
  response,
  next,
) => {
  if (response.headersSent) return next(error);

  const safeError =
    error instanceof AppError
      ? error
      : error instanceof ZodError
        ? new ValidationError()
        : new AppError(500, 'INTERNAL_ERROR', 'Internal server error');

  if (
    capEvents[safeError.code] &&
    !request.originalUrl.endsWith('/invitations/accept')
  ) {
    const auth = response.locals.auth as
      | {
          user: { _id: import('mongoose').Types.ObjectId };
          session: {
            activeOrganizationId?: import('mongoose').Types.ObjectId | null;
          };
          membership: { _id: import('mongoose').Types.ObjectId } | null;
        }
      | undefined;
    if (auth?.session.activeOrganizationId && auth.membership) {
      try {
        await writeTenantDeniedAudit(
          auth.session.activeOrganizationId,
          auth.user._id,
          capEvents[safeError.code]!,
          auth.membership._id,
          String(response.locals.requestId ?? 'unknown'),
        );
      } catch {
        response.status(503).json({
          data: null,
          meta: null,
          error: { code: 'AUDIT_UNAVAILABLE', message: 'Audit unavailable' },
        });
        return;
      }
    }
  }

  if (safeError.statusCode >= 500) {
    logger.error(
      { requestId: response.locals.requestId, code: safeError.code },
      'request failed',
    );
  }

  response.status(safeError.statusCode).json({
    data: null,
    meta: null,
    error: { code: safeError.code, message: safeError.message },
  });
};

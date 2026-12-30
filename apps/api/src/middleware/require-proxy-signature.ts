import type { RequestHandler } from 'express';
import { readEnv } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { verifiedProxyIp } from '../lib/client-ip.js';
import { logger } from '../lib/logger.js';

export const requireProxySignature: RequestHandler = (
  request,
  response,
  next,
) => {
  if (!readEnv().REQUIRE_PROXY_SIGNATURE || verifiedProxyIp(request)) {
    next();
    return;
  }
  logger.warn(
    { requestId: response.locals.requestId, code: 'PROXY_SIGNATURE_REQUIRED' },
    'signed web proxy required',
  );
  next(new AppError(403, 'PROXY_SIGNATURE_REQUIRED', 'Forbidden'));
};

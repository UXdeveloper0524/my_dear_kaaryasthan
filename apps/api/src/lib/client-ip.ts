import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { readEnv } from '../config/env.js';

const maxAgeMs = 30_000;

export function clientIp(request: Request): string {
  const fallback = request.ip ?? request.socket.remoteAddress ?? 'unknown';
  const secret = readEnv().WEB_PROXY_SECRET;
  const ip = request.header('x-kaaryasthan-proxy-ip');
  const time = request.header('x-kaaryasthan-proxy-time');
  const signature = request.header('x-kaaryasthan-proxy-signature');
  if (!secret || !ip || !time || !signature || !isIP(ip)) return fallback;
  const timestamp = Number(time);
  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(Date.now() - timestamp) > maxAgeMs
  )
    return fallback;
  const expected = createHmac('sha256', secret)
    .update(`${ip}\n${time}`)
    .digest();
  if (!/^[a-f0-9]{64}$/i.test(signature)) return fallback;
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
    ? ip
    : fallback;
}

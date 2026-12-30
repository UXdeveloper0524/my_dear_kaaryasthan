import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { pingDatabase } from './lib/db.js';
import app from './app.js';
import { logger } from './lib/logger.js';

vi.mock('./lib/db.js', () => ({ pingDatabase: vi.fn() }));
vi.mock('./middleware/rate-limit.js', () => ({
  rateLimit: (
    _request: unknown,
    response: { setHeader: (name: string, value: string) => void },
    next: () => void,
  ) => {
    response.setHeader('x-test-rate-limit', 'applied');
    next();
  },
}));

beforeAll(() => {
  vi.stubEnv('WEB_ORIGIN', 'http://localhost:3000,https://preview.example.com');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/v1/health', () => {
  it('returns the shared response envelope', async () => {
    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: { status: 'ok', service: 'kaaryasthan-api' },
      meta: null,
      error: null,
    });
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-test-rate-limit']).toBe('applied');
  });

  it('allows the configured web origin', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000');
    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('allows an exact preview origin and rejects a suffix match', async () => {
    const allowed = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://preview.example.com');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'https://preview.example.com',
    );
    const blocked = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://preview.example.com.evil.test');
    expect(blocked.status).toBe(403);
  });

  it('answers credentialed preflight with explicit methods and headers', async () => {
    const response = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type');
    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-allow-methods']).toContain('POST');
    expect(response.headers['access-control-allow-headers']).toContain(
      'Content-Type',
    );
  });

  it('validates query input on a live route', async () => {
    const response = await request(app).get('/api/v1/health?unexpected=1');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects another origin', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://untrusted.example');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('API defaults', () => {
  it('returns a stable error for an unknown route', async () => {
    const response = await request(app).get('/api/v1/missing');
    expect(response.status).toBe(404);
    expect(response.headers['x-test-rate-limit']).toBe('applied');
    expect(response.body.error).toEqual({
      code: 'NOT_FOUND',
      message: 'Resource not found',
    });
  });

  it('serves the OpenAPI document', async () => {
    const response = await request(app).get('/api/v1/openapi.json');
    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.0.3');
    expect(response.headers['x-test-rate-limit']).toBe('applied');
    expect(
      response.body.paths['/api/v1/ready'].get.responses['503'],
    ).toBeDefined();
  });
});

describe('GET /api/v1/ready', () => {
  it('reports ready when MongoDB responds', async () => {
    vi.mocked(pingDatabase).mockResolvedValueOnce();
    const response = await request(app).get('/api/v1/ready');
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
    expect(response.headers['x-test-rate-limit']).toBe('applied');
  });

  it('returns a safe error when MongoDB is unavailable', async () => {
    vi.mocked(pingDatabase).mockRejectedValueOnce(
      new Error('connection failed'),
    );
    const response = await request(app).get('/api/v1/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      data: null,
      meta: null,
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Database unavailable' },
    });
  });
});

describe('signed web proxy gate', () => {
  const secret = 's'.repeat(32);
  beforeAll(() => {
    vi.stubEnv('REQUIRE_PROXY_SIGNATURE', 'true');
    vi.stubEnv('WEB_PROXY_SECRET', secret);
  });

  it('accepts a valid signed web request', async () => {
    const ip = '203.0.113.25';
    const time = String(Date.now());
    const signature = createHmac('sha256', secret)
      .update(`${ip}\n${time}`)
      .digest('hex');
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('x-kaaryasthan-proxy-ip', ip)
      .set('x-kaaryasthan-proxy-time', time)
      .set('x-kaaryasthan-proxy-signature', signature);
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('AUTH_RATE_UNAVAILABLE');
    expect(response.body.error.code).not.toBe('PROXY_SIGNATURE_REQUIRED');
  });

  it('rejects missing and expired signatures with an audit-safe log', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const missing = await request(app).get('/api/v1/auth/me');
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('PROXY_SIGNATURE_REQUIRED');
    const tenant = await request(app).get('/api/v1/organizations/current');
    expect(tenant.status).toBe(403);
    expect(tenant.body.error.code).toBe('PROXY_SIGNATURE_REQUIRED');
    const expired = await request(app)
      .get('/api/v1/auth/me')
      .set('x-kaaryasthan-proxy-ip', '203.0.113.25')
      .set('x-kaaryasthan-proxy-time', String(Date.now() - 60_000))
      .set('x-kaaryasthan-proxy-signature', '0'.repeat(64));
    expect(expired.status).toBe(403);
    expect(expired.body.error.code).toBe('PROXY_SIGNATURE_REQUIRED');
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('203.0.113.25');
    warn.mockRestore();
  });

  it('ignores spoofed forwarding and keeps health and readiness public', async () => {
    const spoofed = await request(app)
      .get('/api/v1/auth/me')
      .set('X-Forwarded-For', '203.0.113.25');
    expect(spoofed.status).toBe(403);
    expect(spoofed.body.error.code).toBe('PROXY_SIGNATURE_REQUIRED');
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    vi.mocked(pingDatabase).mockResolvedValueOnce();
    expect((await request(app).get('/api/v1/ready')).status).toBe(200);
  });
});

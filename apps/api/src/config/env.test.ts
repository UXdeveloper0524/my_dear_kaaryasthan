import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { parseAllowedOrigins, readEnv } from './env.js';

const production = {
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb://127.0.0.1:27017',
  MONGODB_DB_NAME: 'kaaryasthan',
  WEB_ORIGIN: 'https://app.example.com, https://preview.example.com',
  KV_REST_API_URL: 'https://redis.example.com',
  KV_REST_API_TOKEN: 'private-value',
  KEY_MASTER_V1: Buffer.alloc(32, 1).toString('base64url'),
  MAIL_FROM: 'auth@example.com',
  WEB_PUBLIC_URL: 'https://app.example.com',
  MAIL_API_KEY: 'private-mail-value',
  MAIL_PROVIDER: 'resend',
  WEB_PROXY_SECRET: 'a'.repeat(32),
};

describe('environment validation', () => {
  it('requires all production service variables without exposing values', () => {
    const invalid = { ...production, MONGODB_URI: '', KV_REST_API_TOKEN: '' };
    expect(() => readEnv(invalid)).toThrow(
      'Invalid environment variables: MONGODB_URI, KV_REST_API_TOKEN',
    );
    try {
      readEnv({ ...production, KV_REST_API_URL: 'not-a-url' });
    } catch (error) {
      expect(String(error)).not.toContain('not-a-url');
      expect(String(error)).not.toContain('private-value');
    }
  });

  it('refuses production startup without WEB_PROXY_SECRET', () => {
    expect(() => readEnv({ ...production, WEB_PROXY_SECRET: '' })).toThrow(
      'Invalid environment variables: WEB_PROXY_SECRET',
    );
  });

  it('requires signed proxy traffic in production but leaves local direct calls enabled', () => {
    expect(readEnv(production).REQUIRE_PROXY_SIGNATURE).toBe(true);
    expect(readEnv({ NODE_ENV: 'test' }).REQUIRE_PROXY_SIGNATURE).toBe(false);
    expect(() =>
      readEnv({ ...production, REQUIRE_PROXY_SIGNATURE: 'false' }),
    ).toThrow('REQUIRE_PROXY_SIGNATURE');
  });

  it('permits local development without external services', () => {
    expect(readEnv({ NODE_ENV: 'development' }).MONGODB_URI).toBeUndefined();
    expect(readEnv({ NODE_ENV: 'test' }).KV_REST_API_TOKEN).toBeUndefined();
  });

  it('refuses the E2E memory rate store in production and Vercel preview', () => {
    expect(() =>
      readEnv({ ...production, AUTH_E2E_MEMORY_RATE_STORE: 'true' }),
    ).toThrow('AUTH_E2E_MEMORY_RATE_STORE');
    expect(() =>
      readEnv({
        NODE_ENV: 'development',
        VERCEL_ENV: 'preview',
        AUTH_E2E_MEMORY_RATE_STORE: 'true',
      }),
    ).toThrow('AUTH_E2E_MEMORY_RATE_STORE');
  });

  it('validates on the first app request without requiring secrets at import', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const response = await request(app).get('/api/v1/health');
      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('INTERNAL_ERROR');
      expect(JSON.stringify(response.body)).not.toContain('MONGODB_URI');
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it('accepts only exact origins with no wildcard or path', () => {
    expect(parseAllowedOrigins(production.WEB_ORIGIN)).toEqual([
      'https://app.example.com',
      'https://preview.example.com',
    ]);
    expect(() =>
      readEnv({ ...production, WEB_ORIGIN: 'https://*.example.com' }),
    ).toThrow('WEB_ORIGIN');
    expect(() =>
      readEnv({ ...production, WEB_ORIGIN: 'https://app.example.com/path' }),
    ).toThrow('WEB_ORIGIN');
  });
  it('requires HTTPS for production invitation links', () => {
    expect(() =>
      readEnv({ ...production, WEB_PUBLIC_URL: 'http://app.example.com' }),
    ).toThrow('WEB_PUBLIC_URL');
  });
});

import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';

if (
  process.env.NODE_ENV === 'production' ||
  process.env.VERCEL ||
  process.env.MONGODB_URI ||
  process.env.KV_REST_API_URL ||
  process.env.KV_REST_API_TOKEN
)
  throw new Error(
    'E2E server refuses production, Vercel, Atlas and Upstash configuration',
  );
process.env.NODE_ENV = 'development';
process.env.AUTH_E2E_MEMORY_RATE_STORE = 'true';
process.env.AUTH_IP_LIMIT_PER_10_MIN = '1000';
process.env.AUTH_EMAIL_IP_LIMIT_PER_10_MIN = '1000';
process.env.AUTH_DEV_OUTBOX = 'true';
process.env.MONGODB_DB_NAME = 'kaaryasthan_e2e';
process.env.KEY_MASTER_V1 = randomBytes(32).toString('base64url');
process.env.WEB_ORIGIN = process.env.E2E_WEB_ORIGIN ?? 'https://localhost:3000';
process.env.WEB_PUBLIC_URL = process.env.WEB_ORIGIN;
process.env.AUTH_DEV_OUTBOX_DIR = resolve(process.cwd(), '.dev-outbox', 'e2e');
await mkdir(process.env.AUTH_DEV_OUTBOX_DIR, { recursive: true });
const scratch = resolve(process.cwd(), '.dev-outbox', 'e2e-tmp');
await mkdir(scratch, { recursive: true });
process.env.TEMP = scratch;
process.env.TMP = scratch;
process.env.TMPDIR = scratch;
process.env.MONGOMS_DOWNLOAD_DIR = resolve(
  process.cwd(),
  '../../node_modules/.cache/mongodb-binaries',
);
const { MongoMemoryReplSet } = await import('mongodb-memory-server');
const replSet = await MongoMemoryReplSet.create({
  binary: { version: '8.0.38' },
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
process.env.MONGODB_URI = replSet.getUri();
const { default: app } = await import('../src/app.js');
const port = Number(process.env.E2E_API_PORT ?? 4000);
const server = app.listen(port, () =>
  process.stdout.write(`E2E API ready on port ${port}\n`),
);
async function stop() {
  server.close();
  await replSet.stop();
}
process.once('SIGINT', () => {
  void stop();
});
process.once('SIGTERM', () => {
  void stop();
});

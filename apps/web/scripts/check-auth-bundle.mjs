import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';

const budgetKiB = 225;
const routes = [
  '/login',
  '/register',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
];
const root = resolve(import.meta.dirname, '..');
const stats = JSON.parse(
  readFileSync(
    resolve(root, '.next/diagnostics/route-bundle-stats.json'),
    'utf8',
  ),
);
let failed = false;

for (const route of routes) {
  const row = stats.find((item) => item.route === route);
  if (!row?.firstLoadChunkPaths?.length) {
    console.error(`${route}: missing first-load bundle data`);
    failed = true;
    continue;
  }
  const bytes = row.firstLoadChunkPaths.reduce(
    (total, path) => total + gzipSync(readFileSync(resolve(root, path))).length,
    0,
  );
  const kib = bytes / 1024;
  console.log(`${route}: ${kib.toFixed(1)} KiB gzip (budget ${budgetKiB} KiB)`);
  if (kib > budgetKiB) failed = true;
}

if (failed) process.exitCode = 1;

# TaskFlow: Deploying to Vercel

Save as `docs/DEPLOYMENT-VERCEL.md`. Vercel's features and limits change, so confirm details in the current Vercel docs before launch.

## Architecture

```
Browser
  |-- https://app.yourdomain.com  -> Vercel project "taskflow-web" (Next.js, apps/web)
  |-- https://api.yourdomain.com  -> Vercel project "taskflow-api" (Express, apps/api)
                                       |-- MongoDB Atlas
                                       |-- Redis (Upstash / Marketplace)
                                       |-- Object storage (Vercel Blob or S3/R2)
                                       |-- Queue + scheduler (QStash / Inngest / Vercel Cron)
                                       |-- Realtime provider (Pusher / Ably)
                                       |-- WhatsApp Cloud API, Payments, Email
```

## What fits Vercel and what changes

| Need            | Plain Node approach   | Vercel-friendly approach used here                              |
| --------------- | --------------------- | --------------------------------------------------------------- |
| Express API     | Long-running server   | Express exported as a Vercel Function (`export default app`)    |
| Background jobs | BullMQ workers        | `JobQueue` interface, signed HTTP job endpoints, provider queue |
| Scheduled jobs  | node-cron             | Vercel Cron hitting `/internal/cron/*` endpoints                |
| Realtime        | Socket.IO server      | `RealtimeGateway`: managed pub/sub by default                   |
| File uploads    | Multer to disk        | Presigned direct-to-storage uploads                             |
| Reports/exports | In-request generation | Async jobs plus download link                                   |

Notes from Vercel's current docs:

- Express is supported as a backend framework on Vercel.
- WebSockets on Vercel Functions are in public beta, require Fluid compute (and a permission toggle), and need rooms, presence, and pub/sub state stored externally (for example Redis). That is why the default is a managed realtime provider, with a Socket.IO adapter kept as an option once you have verified the beta suits you.
- Cron jobs invoke Vercel Functions. Hobby allows once-per-day schedules only (deploys with more frequent schedules fail); Pro allows once-per-minute. SLA escalation and WhatsApp reminders need minute-level checks, so use Pro or an external scheduler such as the queue provider's schedules.
- Vercel's Hobby plan is intended for personal, non-commercial use. A commercial product should be on Pro or higher; check the current terms.

## Vercel project setup

1. Create two projects from the same Git repository.
   - `taskflow-web`: Root Directory `apps/web`, framework Next.js.
   - `taskflow-api`: Root Directory `apps/api`, framework Express.
2. Enable "Include source files outside of the Root Directory" so `packages/shared` and `packages/config` are available during builds.
3. Use Turborepo build commands (for example `pnpm turbo run build --filter=web`).
4. Set separate environment variables per project and per environment (Production, Preview, Development). Preview deployments must never point at the production database.

## Domains and cookies

Pick one:

- **Subdomains (recommended):** `app.yourdomain.com` and `api.yourdomain.com`. Set `COOKIE_DOMAIN=.yourdomain.com` when cross-subdomain sharing is required; otherwise omit it for host-only API cookies. Phase 3a uses `__Secure-` names, `Secure`, `HttpOnly`, and `SameSite=Lax`. Configure the API CORS allowlist to the web origin and send `credentials: include`.
- **Rewrite proxy (Phase 12a-1 choice):** Next.js rewrites `/api/v1/*` to the API project using server-only `API_URL`. Same-origin cookies avoid cross-site browser restrictions. `proxy.ts` signs the client IP in three headers with `WEB_PROXY_SECRET`; the API accepts these headers only after HMAC and timestamp verification. The local proxy ignores untrusted `X-Forwarded-For`; Vercel ingress supplies the client address. Verify actual client IP separation in Preview. The local `/api/v1/auth/renew` route handler is resolved before the `afterFiles` rewrite.

Add CSRF protection for cookie-authenticated mutations in either setup.

`REQUIRE_PROXY_SIGNATURE` is enabled by default when `NODE_ENV=production` and cannot be disabled there. It is off by default for direct local and test calls. The API requires a valid, at-most-30-second-old `WEB_PROXY_SECRET` HMAC on `/api/v1/auth/*` and tenant routes. Missing, expired or invalid signatures return `403 PROXY_SIGNATURE_REQUIRED`; the denial log includes only the request ID and stable code. `/api/v1/health`, `/api/v1/ready` and `/api/v1/openapi.json` stay public. Future public API-key endpoints must use a separate `/api/v1/public/*` router mounted before the cookie-auth proxy gate, with their own authentication and rate limits. Do not put cookie-auth routes in that group. Verify the signed headers and real client-IP separation through the actual web rewrite on Preview before deployment.

Phase 12a-2 needs no new environment variables or index changes. Deploy the API before the web app: the web app requires the new `user.mfaEnabled` field and the `INVALID_PASSWORD` code. Any new web page must be added to the `proxy.ts` matcher, or it will render without the CSP nonce and signed proxy headers.

Set `E2E_WEB_PORT` and `E2E_API_PORT` to run Playwright when ports 3000 or 4000 are already in use. The Playwright server sets `E2E_TEST=true` on the web app only in local development to expose a refresh probe. The probe returns 404 in production. Its API harness enables an in-memory rate store with elevated limits so Chrome and Edge tests can share one process; production limits remain unchanged.

## Environment variables (starting list)

| Project and stage                  | Variable                                                                                      | Current requirement                                                                                                                                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API, Vercel Production and Preview | `NODE_ENV`                                                                                    | Set to `production`; the required-variable check follows `NODE_ENV`, not the Vercel environment label.                                                                                                                                 |
| API, when `NODE_ENV=production`    | `MONGODB_URI`, `MONGODB_DB_NAME`                                                              | Required; use a separate Atlas database and credential for Preview.                                                                                                                                                                    |
| API, when `NODE_ENV=production`    | `KV_REST_API_URL`, `KV_REST_API_TOKEN`                                                        | Required Upstash REST pair. A Redis outage fails the general limiter open, but missing credentials fail configuration validation.                                                                                                      |
| API, when `NODE_ENV=production`    | `WEB_ORIGIN`                                                                                  | Required exact, comma-separated web origin allowlist; configure Preview separately.                                                                                                                                                    |
| API, when `NODE_ENV=production`    | `KEY_MASTER_V1`, `MAIL_PROVIDER`, `MAIL_API_KEY`, `MAIL_FROM`, `WEB_PUBLIC_URL`               | Required for Phase 3 auth; use a different master key and mail configuration per environment. Set `MAIL_PROVIDER=resend`.                                                                                                              |
| API, all stages                    | `AUTH_ACTIVE_KEY_VERSION`, `KEY_MASTER_V2`                                                    | Version defaults to 1; provide `KEY_MASTER_V2` before selecting version 2. Preserve old keys until protected data has been migrated or expired.                                                                                        |
| API, all stages                    | `JWT_ISSUER`, `JWT_AUDIENCE`, `COOKIE_DOMAIN`                                                 | Issuer and audience have defaults; cookie domain is optional. Keep Preview and Production cookie domains separate.                                                                                                                     |
| API, all stages                    | `AUTH_SESSION_ABSOLUTE_DAYS`, `AUTH_SESSION_IDLE_HOURS`                                       | Optional, default 30 days absolute and 168 hours idle.                                                                                                                                                                                 |
| API, all stages                    | `AUTH_IP_LIMIT_PER_10_MIN`, `AUTH_EMAIL_IP_LIMIT_PER_10_MIN`, `AUTH_EMAIL_DELAY_BASE_SECONDS` | Optional, default 30, 5, and 2. Phase 3b also has fixed fail-closed per-user limits of 5 per action and user/IP in 10 minutes.                                                                                                         |
| API, all stages                    | `MAX_ORGANIZATIONS_PER_USER`, `SESSION_TOUCH_INTERVAL_SECONDS`                                | Phase 4a defaults: 3 created organizations per user, 300 seconds between lastSeenAt writes.                                                                                                                                            |
| API, internal jobs                 | `CRON_SECRET`, `JOB_SIGNING_SECRET`                                                           | Phase 4a SystemContext guard accepts only verified scheduler or signed job infrastructure. Both secrets require at least 32 characters when configured. Set before enabling internal callers; no scans or internal job routes run yet. |
| API, local development only        | `AUTH_DEV_OUTBOX`                                                                             | Optional; `true` writes full messages into ignored `.dev-outbox`, never logs. Rejected outside local `NODE_ENV=development`.                                                                                                           |
| API, local development             | `PORT`                                                                                        | Optional, defaults to 4000. External-service variables may be omitted.                                                                                                                                                                 |
| API and web, same environment      | `WEB_PROXY_SECRET`                                                                            | Required in production; same random secret on the paired projects, at least 32 characters. Rotate both together. Never expose with `NEXT_PUBLIC_`.                                                                                     |
| Web, server only                   | `API_URL`                                                                                     | API deployment origin, for example `https://api.example.com`; used by rewrite, server session check and renew route. No trailing path.                                                                                                 |
| API, E2E local development only    | `AUTH_E2E_MEMORY_RATE_STORE`, `AUTH_DEV_OUTBOX_DIR`                                           | Explicit in-memory limiter and ignored outbox folder for the Playwright harness only. Refused in production and on Vercel. Neither Atlas nor Upstash is loaded by that harness.                                                        |

`KEY_MASTER_V1` must decode to at least 32 bytes and must differ between environments. Production-mode startup requires the master key and mail settings. The JWT key is derived from the versioned master key with HKDF; do not set a separate `JWT_ACCESS_SECRET`. Phase 3b introduces no new environment variables. Before Phase 4a deployment, run `pnpm --filter @kaaryasthan/api migrate:tenant-indexes --apply` against Atlas dev, inspect the index and explain output, and then apply to Preview and Production under the normal migration process. Later provider secrets include queue, realtime, storage, WhatsApp, payments, and error tracking credentials.

Index migrations use `apps/api/.env.local` for the Atlas URI and database name. From the repo root, run `pnpm --filter @kaaryasthan/api migrate:auth-indexes --apply` and `pnpm --filter @kaaryasthan/api migrate:tenant-indexes --apply` for `kaaryasthan_dev`. A non-dev target requires both an explicit name and confirmation, for example `pnpm --filter @kaaryasthan/api migrate:tenant-indexes --apply --database kaaryasthan_preview --i-understand-this-is-not-dev`. Set the environment URI to the matching cluster first and inspect the name printed before changes begin. Both scripts print the database **name** only; they never print the URI. Preview and Production migrations must be reviewed and run separately after dev verification.

Phase 3a's local password denylist is a checked-in copy of [SecLists 10k-most-common](https://github.com/danielmiessler/SecLists/blob/master/Passwords/Common-Credentials/10k-most-common.txt) plus project-specific entries. Its [MIT license](../apps/api/src/lib/SECLISTS-LICENSE.txt) is included. Confirm in an API Preview deployment that the function bundle includes `common-passwords.txt` before enabling registration; the local TypeScript build does not validate Vercel file tracing.

Zod validates on the first serverless request, while the local server validates before listening; build tooling does not need production secrets. Validation errors name variables only, and the HTTP error response stays generic. Tests clear inherited database and Upstash variables before app imports and never load `.env` files.

`WEB_ORIGIN` contains exact, comma-separated origins with no wildcard, path, or trailing slash. Credentialed CORS reflects only a listed origin and allows explicit methods and headers. Preview web deployments need a **stable branch URL alias** added to the API Preview project's `WEB_ORIGIN`; changing per-commit preview URLs will not match the allowlist. Keep Production and Preview allowlists separate. CORS is a browser policy, not API authorization.

The general `/api/v1` Upstash limiter allows 60 requests per minute per client IP and fails open during a Redis outage. Phase 3a auth routes have a separate fail-closed limiter: default 30 per IP and 5 per email/IP pair in 10 minutes, with a bounded `Retry-After` delay. Keys use purpose-separated HMACs, never raw email or IP. Vercel overwrites `X-Forwarded-For`; Express trusts one Vercel proxy hop and local Express trusts no forwarding header. Auth responses have `Cache-Control: no-store`; mutation requests use `X-CSRF-Token`. `Origin: null` is rejected.

The refresh cookie is restricted to `Path=/api/v1/auth`. `SameSite=Lax` assumes the web and API use the same site; separate Preview `vercel.app` hostnames may require a same-origin rewrite or dedicated Preview subdomains before browser auth can be accepted. A stable Preview web origin remains required in `WEB_ORIGIN`.

Phase 12a-1 uses the same-origin rewrite. Set the API project's `WEB_ORIGIN` and `WEB_PUBLIC_URL` to the web origin of the same stage. Preview needs a stable branch URL alias because the API uses an exact origin allowlist and email links must point to a stable web address. Preview Deployment Protection can block the web project's rewrite target; test the complete browser request path with the actual protection settings. The verification email links to `/verify-email#token=...`; password reset and invitation links point to `/reset-password#token=...` and the invitation landing route, which are planned for Stop 2.

On Windows, run the API on port 4000 and the web on port 3000. Use `pnpm --filter @kaaryasthan/web dev` for plain localhost. Chrome and Edge accepted the API's `__Secure-`, `HttpOnly`, `Secure`, `SameSite=Lax` cookies on `http://localhost:3000` in the Stop 1 Playwright smoke test. `next dev --experimental-https` was also attempted, but certificate generation stalled before the server listened, so HTTPS browser behavior remains unverified on this machine. The default Playwright harness uses plain localhost, MongoMemoryReplSet and an in-memory rate store; it sets MongoDB scratch files on D: because C: has little free space. Browser tests do not prove Preview behavior. `proxy.ts` applies a per-request CSP nonce to app and auth pages, so those pages render dynamically and cannot use a static CDN HTML cache.

Phase 2 preview acceptance is pending until the deployed API's `/api/v1/health` and `/api/v1/ready` responses are recorded. Local Supertest and in-memory replica-set results do not prove Atlas connectivity or Upstash behavior in Preview.

Phase 3 API behavior is covered by local in-memory replica-set tests, but Preview and Production verification remain pending. In those environments, verify `Secure` and `HttpOnly` cookie attributes, CORS and CSRF across the actual web/API domains, Redis fail-closed auth limits, Atlas index migration, Vercel `waitUntil`, and real Resend delivery. The eight manual case results have not been supplied. The approved 10-second refresh reuse grace returns 409 without family revocation; reuse after the grace revokes the family. This does not meet an unconditional “any stolen refresh-token reuse revokes the family” rule. Security notification outbox retries also await a scheduler decision.

Phase 3b forgot-password returns 202 before account lookup; `waitUntil` keeps the email task alive on Vercel. Local Node runs it as a promise without a worker. The reset link uses `<WEB_PUBLIC_URL>/reset-password#token=...`; the browser reads the fragment and POSTs the token to the API. `AUTH_DEV_OUTBOX=true` writes email to git-ignored `.dev-outbox` only in local development, never to Pino logs. Security notification retry records contain no token or message body. A retry sweep depends on the pending scheduler decision. A user who loses both the authenticator and recovery codes cannot self-serve; a future admin-assisted reset needs out-of-band identity verification, privileged review, an audit record, session revocation, and email notice.

## Cron (apps/api/vercel.json)

Phase 4b-1 adds no secrets. Invitation links use only `WEB_PUBLIC_URL`, which must be HTTPS in production, and carry the token in a fragment. The API never builds links from request headers. Invitation delivery runs after commit with `waitUntil`; failed delivery leaves the invitation active for authorized resend and does not change the generic HTTP response. Role-change, deactivation, and transfer notifications use the secret-free auth notification outbox. Apply the extended tenant index migration in Atlas dev and inspect its partial-index explain output before Preview or Production.

Phase 4b-2 adds no environment variables. `departments`, `teams`, `memberProfiles`, `leave`, and membership department lookups require the extended tenant migration. In `apps/api/.env.local`, confirm `MONGODB_DB_NAME=kaaryasthan_dev` without displaying the URI. Run `pnpm --filter @kaaryasthan/api migrate:tenant-indexes --apply` from the repo root. The script prints only the database name and index names. The temporary explain check uses `kaaryasthan_explain_tmp`, refuses a preexisting collection there, seeds 5,000 synthetic memberships and leaves, prints `executionStats`, then drops only its two collections. Run it from `apps/api` with `node --env-file=.env.local --import tsx scripts/explain-phase4b2.ts`.

Define schedules in `vercel.json` under `crons`, pointing at internal endpoints, for example:

- SLA and blocker scan: every minute (Pro)
- Notification digests: daily or hourly
- Forecast refresh: hourly or nightly
- Cleanup (expired sessions, trash retention): daily

Protect every cron and job endpoint: verify the `CRON_SECRET` bearer token Vercel sends for cron calls (confirm the exact mechanism in current docs) and signatures for queue provider calls. Each run processes a bounded batch, then enqueues a continuation if work remains.

## MongoDB and serverless

- Use MongoDB Atlas (replica set). Cache the client on `globalThis`; keep `maxPoolSize` small to avoid exhausting Atlas connections when many function instances run.
- Vercel function IPs are not fixed. Use Atlas's supported integration or network option for Vercel, or an IP allowlist of `0.0.0.0/0` combined with strong credentials and TLS only if you accept that trade-off.
- Create indexes through a migration script, not at request time.

## Webhooks

WhatsApp, payments, and Git providers must get a fast response. Verify the signature, store the raw event idempotently, return 200, and process via the job queue.

## Go-live checklist

- [ ] Separate Atlas databases and credentials for production and preview
- [ ] Pro plan (or higher) for production if minute-level cron is used
- [ ] All secrets set; none in the repo or in client bundles
- [ ] Cron schedules deployed and endpoints reject unsigned calls
- [ ] Realtime provider keys set; the app degrades gracefully if it is down
- [ ] Presigned upload CORS configured on the storage bucket
- [ ] WhatsApp webhook verified, templates approved, opt-in flow tested
- [ ] Payment webhooks verified in test mode, then live
- [ ] Sentry and logging working; alerts configured
- [ ] Backups enabled and a restore tested
- [ ] Tenant isolation tests and security review passed
- [ ] Lighthouse and accessibility checks passed on key pages

# API contract

Base path: /api/v1. The foundation, Phase 3 auth, and Phase 4a tenant routes below are implemented; later module routes are planned. Ordinary API responses use { data, meta, error }, while **GET /api/v1/openapi.json** returns the raw OpenAPI document. Errors have stable codes and an x-request-id header. Sessions are global; the active organization comes only from the stored session and is rechecked against active membership.

## Live Phase 2 routes

| Method and path          | Successful response               | Other current behavior                                                  |
| ------------------------ | --------------------------------- | ----------------------------------------------------------------------- |
| GET /api/v1/health       | 200 envelope with status `ok`     | 400 VALIDATION_ERROR for unexpected query parameters; no database check |
| GET /api/v1/ready        | 200 envelope after a MongoDB ping | 503 DATABASE_UNAVAILABLE if the database cannot be reached              |
| GET /api/v1/openapi.json | 200 raw OpenAPI 3.0 document      | The only unwrapped successful response                                  |

## Phase 3a auth routes

All routes below begin `/api/v1/auth`, return `Cache-Control: private, no-store` and `Vary: Origin`, and use shared Zod schemas where they take JSON input. Access credentials are 15-minute HS256 JWTs in `HttpOnly` cookies; opaque refresh tokens rotate. Obtain a CSRF token from `GET /csrf`, send it as `X-CSRF-Token` on mutations, and obtain a new CSRF token after login. Cookies are sent with `credentials: include`.

| Route                       | Request                        | Successful response                                                                                                                                                      |
| --------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET /csrf                   | No body                        | `{csrfToken}` and signed CSRF cookie                                                                                                                                     |
| POST /register              | `{email,password,displayName}` | 202 `{accepted:true}` for new or existing email; existing email receives an account notice                                                                               |
| POST /verify-email/resend   | `{email}`                      | 202 `{accepted:true}`                                                                                                                                                    |
| POST /verify-email          | `{token}`                      | 200 `{verified:true}`; token expires after 24 hours and only newest token works                                                                                          |
| POST /login                 | `{email,password}`             | 200 `{user,session}` and access/refresh cookies, or `{mfaRequired:true,challengeToken}` with no session; unverified correct credentials receive 403 `EMAIL_NOT_VERIFIED` |
| POST /refresh               | Refresh cookie                 | 200 `{user,session}` and rotated cookies; used token within 10 seconds returns 409 `REFRESH_RETRY`, later reuse revokes the family                                       |
| POST /logout                | Cookies                        | 200 `{loggedOut:true}` and cleared cookies                                                                                                                               |
| GET /me                     | Access cookie                  | 200 `{user,session}`                                                                                                                                                     |
| GET /sessions               | Access cookie                  | 200 `{sessions:[...]}` up to 100 active devices                                                                                                                          |
| DELETE /sessions/:sessionId | Access cookie                  | 200 `{revoked:true}` for an owned session                                                                                                                                |

Verification emails link to `/verify-email#token=...`; the browser removes the fragment before POSTing the token. Reset emails use `/reset-password#token=...` and invitations use `/invitations/accept#token=...`. The web route for each link must exist before sending the email in that environment.

The auth limiter defaults to 30 requests per IP and 5 per email/IP pair per 10 minutes. It fails closed with 503 `AUTH_RATE_UNAVAILABLE` if Redis cannot enforce it. Excess requests return 429 `AUTH_RATE_LIMITED` with `Retry-After`. Email and IP keys are HMACs. Missing or mismatched CSRF tokens return 403 `CSRF_INVALID`. Login with an unknown email or wrong password returns the same 401 `INVALID_CREDENTIALS`. Phase 3b reset tokens expire after one hour and new issuance invalidates older reset tokens.

All `/api/v1` routes can return 429 `RATE_LIMITED` under the general limiter. Auth routes also return 429 `AUTH_RATE_LIMITED` or 503 `AUTH_RATE_UNAVAILABLE` under the separate fail-closed limiter. A disallowed browser Origin returns 403 `ORIGIN_NOT_ALLOWED`; an invalid production configuration fails the request with a generic 500 without revealing values.

## Phase 4a tenant routes

All paths begin `/api/v1`. They use the access cookie, `Cache-Control: private, no-store`, `Vary: Origin`, and shared Zod validation. Mutations require `X-CSRF-Token`. The CSRF cookie uses Path `/` so the browser sends it to organization and role routes. Lists use an opaque HMAC-signed cursor and `limit` (default 50, maximum 100); pass `nextCursor` back unchanged. Cursors are bound to the list, `_id` ascending sort, and user or organization; malformed or altered cursors return 400 `INVALID_CURSOR` or `VALIDATION_ERROR`. Other-tenant and invisible resource IDs return 404; a visible but forbidden action returns 403. Organization creation and switching use fail-closed per-user Redis limits of five requests per action per ten minutes.

| Route                        | Request                 | Success                                                                            | Gate                                                            |
| ---------------------------- | ----------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| POST /organizations          | `{name,slug,settings?}` | 201 `{organization,membership:{role:"Owner"}}`                                     | Verified email, three organizations created per user by default |
| GET /organizations           | `cursor?,limit?`        | `{items,nextCursor}` for active memberships                                        | Signed-in user                                                  |
| GET /organizations/current   | None                    | `{organization,membership,role}`; settings included only for `organization.manage` | `organization.view`                                             |
| PATCH /organizations/current | `{name?,settings?}`     | `{organization}`                                                                   | `organization.manage`                                           |
| POST /organizations/switch   | `{organizationId}`      | `{activeOrganizationId,organization}`                                              | Active membership in target organization                        |
| GET /roles                   | `cursor?,limit?`        | `{items,nextCursor}`                                                               | `roles.view`                                                    |
| POST /roles                  | `{name,rank,grants}`    | 201 `{role}`                                                                       | `roles.manage`; grant and rank ceilings                         |
| GET /roles/:roleId           | None                    | `{role}`                                                                           | `roles.view`                                                    |
| PATCH /roles/:roleId         | `{name?,rank?,grants?}` | `{role}`                                                                           | `roles.manage`; custom role only                                |
| DELETE /roles/:roleId        | None                    | `{deleted:true}`                                                                   | `roles.manage`; unassigned custom role only                     |

Login selects an active organization when exactly one membership exists or a remembered active membership exists; otherwise `activeOrganizationId` remains null. Deactivation removes tenant access on the next request. Refresh rechecks membership. No route accepts a caller-supplied organizationId as authorization; the switch request uses it only as a candidate and verifies membership.

## Phase 4b-1 people routes

All paths begin `/api/v1`. Every mutation requires the access cookie and `X-CSRF-Token`, and has a fail-closed per-user limit. Lists use `cursor` and `limit`. Resource IDs outside the active organization return 404. An invitation accept response is always 202 `{accepted:true}` for an invalid, expired, used, wrong-email, or no-longer-authorized token. Acceptance requires a verified signed-in account; its session selects the new organization only when no organization is already active.

| Route                                         | Request                                | Success                                                                               | Policy                                                               |
| --------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| GET /memberships                              | `cursor?,limit?`                       | `{items,nextCursor}`                                                                  | `members.directory`                                                  |
| GET /memberships/:memberId                    | None                                   | `{member}`                                                                            | `members.view`; S scope resolved from managed department or led team |
| PATCH /memberships/:memberId/role             | `{roleId}`                             | `{changed:true}`                                                                      | `members.invite_and_deactivate`, rank and grant ceiling              |
| POST /memberships/:memberId/deactivate        | None                                   | `{changed:true}`                                                                      | `members.invite_and_deactivate`                                      |
| POST /memberships/:memberId/reactivate        | None                                   | `{changed:true}`                                                                      | `members.invite_and_deactivate`                                      |
| POST /memberships/me/leave                    | None                                   | `{left:true}`                                                                         | Active non-Owner                                                     |
| GET /invitations                              | `cursor?,limit?`                       | `{items,nextCursor}`; each item includes `deliveryStatus` and `lastDeliveryAttemptAt` | `members.invite_and_deactivate` Y or resolved S scope                |
| POST /invitations                             | `{email,roleId,departmentId?,teamId?}` | 202 `{accepted:true,invitationId}`                                                    | `members.invite_and_deactivate` Y or resolved S; no Owner invite     |
| POST /invitations/:invitationId/resend        | None                                   | 202 `{accepted:true}`                                                                 | `members.invite_and_deactivate` Y or resolved S scope                |
| POST /invitations/:invitationId/revoke        | None                                   | 202 `{accepted:true}`                                                                 | `members.invite_and_deactivate` Y or resolved S scope                |
| POST /invitations/accept                      | `{token}`                              | 202 `{accepted:true}`                                                                 | Verified account, matching email and inviter authority recheck       |
| POST /ownership-transfers                     | `{memberId,password}`                  | 201 `{id,expiresAt}`                                                                  | Current Owner, password and MFA step-up                              |
| POST /ownership-transfers/:transferId/accept  | `{password}`                           | `{state:"accepted"}`                                                                  | Target active member, password and MFA step-up                       |
| POST /ownership-transfers/:transferId/cancel  | None                                   | `{state:"cancelled"}`                                                                 | Initiating Owner                                                     |
| POST /ownership-transfers/:transferId/decline | None                                   | `{state:"declined"}`                                                                  | Target active member                                                 |

`GET /memberships` is an organization-wide minimal directory: `id`, `name`, and `avatar` only, even for Owner. `GET /memberships/scoped` and detail return members visible through `members.view`; Manager and Team Lead have S scope. Invitations last seven days; one pending invitation per organization and email. Resend has a one-minute cooldown and a limit of five per day. S-scoped invitation creation requires a managed department or led team; acceptance rechecks that assignment and returns the same generic 202 if it was deleted. Ownership transfers expire after 48 hours, permit one pending transfer per organization, and atomically make the former Owner an Admin. The Owner cannot be demoted, deactivated, or leave before transfer.

## Phase 4b-2 people routes

All paths begin `/api/v1`. Mutations require CSRF and per-user rate limiting. List cursors bind organization, route, and sort. Out-of-scope resource IDs return 404.

| Route                                          | Request                                                       | Success                                         | Permission                                        |
| ---------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------- |
| GET /memberships/scoped                        | `cursor?,limit?`                                              | `{items,nextCursor}` with scoped member details | `members.view`                                    |
| PATCH /memberships/:memberId/department        | `{departmentId:string\|null}`                                 | `{changed}`                                     | `departments_and_teams.manage` Y                  |
| GET,POST /departments                          | list: `cursor?,limit?`; create: `{name,managerId?}`           | list or department                              | view / manage                                     |
| GET,PATCH,DELETE /departments/:departmentId    | patch: `{name?,managerId?}`                                   | department or `{deleted:true}`                  | view / manage; create and delete require Y        |
| GET,POST /teams                                | list: `cursor?,limit?`; create: `{departmentId,name,leadId?}` | list or team                                    | view / manage; S may create in managed department |
| GET,PATCH,DELETE /teams/:teamId                | patch: `{name?,leadId?}`                                      | team or `{deleted:true}`                        | view / manage with S resolution                   |
| POST /teams/:teamId/members                    | `{memberId}`                                                  | `{changed:true}`                                | `departments_and_teams.manage`                    |
| DELETE /teams/:teamId/members/:memberId        | None                                                          | `{changed:true}`                                | `departments_and_teams.manage`                    |
| GET,PATCH /profiles/me                         | patch: `{timezone?,availability?,workingHours?}`              | `{profile}`                                     | `profile.self_manage`                             |
| POST /leave                                    | `{startDate,endDate}` (inclusive local dates)                 | `{leave}`                                       | `leave.request`                                   |
| GET /leave/mine, GET /leave/pending            | `cursor?,limit?`                                              | `{items,nextCursor}`                            | `leave.request` / `leave.approve`                 |
| POST /leave/:leaveId/approve, /reject, /cancel | None                                                          | `{status}`                                      | `leave.approve` / `leave.request`                 |

Caps: 200 teams per organization, 500 members per team, 100 managed or led assignments per actor, and 5,000 unique resolved members per scoped read. The cap itself is allowed; exceeding it returns `409 TEAM_LIMIT`, `TEAM_MEMBER_LIMIT`, `SCOPE_ASSIGNMENT_LIMIT`, or `SCOPE_LIST_LIMIT` and records a denied audit event. If that audit write fails, the response is `503 AUDIT_UNAVAILABLE`. Leave has no free-text reason in this phase. A pending leave is decided once; approved leave may be cancelled by its requester before its first local date.
An otherwise valid invitation to a full team also returns `409 TEAM_MEMBER_LIMIT` and records the denial. Other invalid invitation tokens retain their generic response.

## Planned routes by module

| Module                      | Endpoints under /api/v1                                                                                                                                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth (later)                | Google/Microsoft OAuth is an optional later sub-step                                                                                                                                                                                                                                                    |
| Projects and planning       | GET,POST /projects, /project-templates; GET,PATCH,DELETE /projects/:id; POST /projects/:id/clone, /projects/:id/archive; GET,PUT /projects/:id/workflow; GET,POST /projects/:id/sprints, /projects/:id/milestones, /projects/:id/goals                                                                  |
| Tasks and collaboration     | GET,POST /projects/:projectId/tasks; GET,PATCH,DELETE /tasks/:id; POST /tasks/:id/move, /tasks/:id/complete, /tasks/:id/restore; GET,POST /tasks/:id/comments, /tasks/:id/dependencies, /tasks/:id/time-entries; GET,POST /saved-filters; GET,POST /projects/:id/docs                                   |
| Attachments                 | POST /attachments/upload-url for an authorized direct upload; POST /attachments/complete; GET /attachments/:id/download-url                                                                                                                                                                             |
| Notifications               | GET /notifications; PATCH /notifications/:id/read; GET,PUT /notification-preferences                                                                                                                                                                                                                    |
| Blockers                    | GET,POST /tasks/:taskId/blockers; GET,PATCH /blockers/:id; POST /blockers/:id/resolve, /blockers/:id/cancel; GET /blockers/waiting-on-me, /blockers/waiting-on-others, /blockers/stalled, /blockers/analytics; GET,PUT /escalation-policies/:id                                                         |
| Request desk and SLA        | GET,POST /request-types, /requests, /sla-policies, /business-calendars; GET,PATCH /request-types/:id, /requests/:id; POST /requests/:id/assign, /requests/:id/convert-to-task, /requests/:id/feedback; GET /approvals/inbox; POST /approvals/:id/decide, /approvals/:id/delegate; GET /requests/reports |
| Forecasting                 | POST /forecasts; GET /forecasts/:runId, /projects/:id/forecast-snapshots; POST /forecasts/scenarios                                                                                                                                                                                                     |
| WhatsApp                    | POST /whatsapp/link/start, /whatsapp/link/verify, /whatsapp/opt-out; GET,PUT /whatsapp/preferences; GET /whatsapp/messages; GET,POST /webhooks/whatsapp                                                                                                                                                 |
| Reporting and exports       | GET /projects/:id/backlog, /projects/:id/workload, /projects/:id/reports; POST /exports; GET /exports/:id; GET /exports/:id/download-url                                                                                                                                                                |
| Automation and integrations | GET,POST /automation-rules, /outgoing-webhooks, /api-keys, /integrations; GET /automation-runs; POST /imports; POST /webhooks/github, /webhooks/gitlab                                                                                                                                                  |
| Administration and billing  | GET /admin/audit-logs, /admin/usage; GET,PUT /admin/branding, /admin/retention; GET /plans, /subscription; POST /subscription/checkout; POST /webhooks/stripe, /webhooks/razorpay; POST /tenant-exports                                                                                                 |

Webhook routes use the provider's signature and an idempotent receipt. Internal /internal/jobs/* and /internal/cron/* routes sit outside the public versioned API, require signatures or CRON_SECRET, and process bounded work. No public endpoint accepts organizationId as authority.

## Phase 3b auth routes

All paths are under `/api/v1/auth`, use shared Zod schemas, and return `Cache-Control: no-store`.

| Route                               | Request                         | Success                                                                  |
| ----------------------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| POST /forgot-password               | `{email}`                       | 202 `{accepted:true}` immediately; asynchronous email for known accounts |
| POST /reset-password                | `{token,newPassword}`           | `{reset:true}`; verifies email and revokes all sessions                  |
| POST /change-password               | `{currentPassword,newPassword}` | `{changed:true}`; keeps the current session                              |
| POST /2fa/setup                     | `{password}`                    | `{otpauthUri}`; pending secret bound to session for 10 minutes           |
| POST /2fa/setup/confirm             | `{code}`                        | `{enabled:true,recoveryCodes}`; codes shown once                         |
| POST /2fa/challenge                 | `{challengeToken,factor,code}`  | `{user,session,remainingRecoveryCodes?}` and cookies                     |
| POST /2fa/disable                   | `{password,factor,code}`        | `{enabled:false}`                                                        |
| POST /2fa/recovery-codes/regenerate | `{password,code}`               | `{recoveryCodes,remainingCount:10}`                                      |

`user` in every `{user,session}` response includes `mfaEnabled`. A wrong password on `/change-password` or a `/2fa/*` route returns 401 `INVALID_PASSWORD`, and a wrong code returns 401 `INVALID_MFA_CODE`. Only 401 `UNAUTHORIZED` means the session ended; clients must not refresh and retry on the others, because each retry spends a limited attempt.

Correct-password login on a 2FA account returns `{mfaRequired:true,challengeToken}` without a session. The challenge expires in 5 minutes and permits at most 5 atomically reserved attempts. TOTP accepts a 30-second step plus or minus one and rejects replay. Recovery codes are single use. Reset tokens last 1 hour; a new request invalidates earlier tokens. Reset never signs the user in and does not bypass 2FA. Sensitive authenticated routes have an additional fail-closed limit of 5 requests per user and per user/IP in 10 minutes.

## Current foundation behavior

- GET /api/v1/ready checks MongoDB, while GET /api/v1/health is a liveness response and does not depend on MongoDB.
- All /api/v1 routes use a general Upstash limit of 60 requests per minute per client IP. A limit returns 429 RATE_LIMITED with Retry-After. The general limiter **fails open** if Upstash is unavailable, logging the outage without raw IPs; health and readiness remain reachable. Missing credentials fail configuration validation in Production; local development and tests may run without Redis. Implemented auth routes have a separate fail-closed limit. CORS preflight is answered before the limiter.
- Requests from configured exact origins receive credentialed CORS headers. `WEB_ORIGIN` is a comma-separated allowlist; wildcard origins are rejected. The liveness endpoint accepts no query parameters and returns VALIDATION_ERROR for unexpected ones.
- Mutations that may be retried accept an idempotency key when implemented. Concurrent edits use version checks. Upload request bodies do not carry file bytes.

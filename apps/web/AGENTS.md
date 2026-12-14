# AGENTS.md: apps/web (Next.js App Router on Vercel)

Place this file at `apps/web/AGENTS.md`. It adds to the root project rules and the global frontend agent.

## Structure
```
src/
  app/
    (auth)/        login, register, forgot/reset, verify, 2fa
    (app)/         authenticated app shell: dashboard, projects, tasks, requests, reports
    (admin)/       admin panel
    (portal)/      requester portal and public request forms
  features/<name>/ components, hooks, api, schemas, types (tasks, projects, blockers, requests, forecast, whatsapp, ...)
  components/ui/   shadcn/ui primitives and design system
  lib/             api client, auth helpers, realtime provider, utils, i18n
  proxy.ts         route protection, CSP nonce and signed client IP
```

## Rules
- Server Components by default. `"use client"` only for interactivity (boards, forms, drag-and-drop, realtime, charts) and keep client boundaries small.
- Initial data loads on the server where it helps; TanStack Query handles interactive data, mutations, and cache invalidation. Define query keys in one place per feature.
- Typed API client in `lib/api` using Zod schemas and types from `packages/shared`. No `fetch` calls scattered in components.
- Auth: httpOnly cookies set by the API through the same-origin `/api/v1/*` rewrite. `proxy.ts` makes a cheap cookie-presence check and adds the CSP nonce; server components call the API with forwarded cookies for the authoritative check. The `/api/v1/auth/renew` route handler refreshes on navigation before rendering. Never store tokens in browser storage.
- Keep `API_URL` and `WEB_PROXY_SECRET` server-only. The rewrite and proxy sign the client IP for API rate limits; browser requests use relative `/api/v1/*` paths. The renew route takes precedence over the `afterFiles` API rewrite.
- Permission-aware UI via a `can(permission)` helper backed by `packages/shared`. The API remains the authority.
- Realtime through a `RealtimeProvider` that talks to the `RealtimeGateway` client adapter (managed provider by default). On events, update the TanStack Query cache; show presence and live board changes.
- Optimistic updates for drag-and-drop, status changes, and quick edits, with rollback and a visible error on failure.
- Forms: React Hook Form + Zod, inline errors from API validation responses, disabled submit while pending.
- Drag-and-drop with dnd-kit, including keyboard sensors and screen reader announcements.
- Heavy components (Gantt, charts, rich-text editor) loaded with dynamic imports.
- i18n with next-intl from day one; no hard-coded user-facing strings in components. Dark/light mode with next-themes.
- Accessibility: WCAG 2.1 AA, visible focus, labels, ARIA live regions for async updates, reduced-motion support.
- Performance: `next/image`, `next/font`, route-level `loading.tsx` and `error.tsx`, no unnecessary client JS, watch bundle size.
- Environment: only `NEXT_PUBLIC_*` values reach the browser. Server secrets stay server-side.

## Testing
- Vitest + React Testing Library for components and hooks (permission states, form validation, optimistic rollback).
- Playwright for critical flows: login, create project, create and move task, raise and resolve a blocker, submit and approve a request.
- Run `pnpm --filter web lint`, `typecheck`, `test`, and `build` before reporting done. Check at mobile, tablet, and desktop widths and with the keyboard only.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Threat Model

## Project Overview

ConduitCount / Pipeyard Count — an inventory counting application. Production backend is an
Express 5 API (`artifacts/api-server`) using PostgreSQL + Drizzle ORM, Clerk for authentication,
and Replit Object Storage (GCS via the Replit sidecar) for images. A web client
(`artifacts/pipeyard-count`) and a design/mockup sandbox (`artifacts/mockup-sandbox`, dev-only,
`/__mockup`) are also present. Users count catalog items into sessions, attach photos, and can
work in a personal scope or in shared "Yards" (workspaces) with role-based membership.

## Assets

- **User accounts / sessions** — Clerk-managed identities and session tokens. Compromise enables
  impersonation and access to all of a user's yards and data.
- **Yard (workspace) data** — catalog items, count sessions, count lines, photo sets, yard maps,
  and uploaded images. Business- and privacy-sensitive; scoped to a yard's members.
- **Membership & roles** — owner/admin/member rows govern who may invite, remove members, rename,
  and copy private data. Privilege escalation here crosses the user/admin boundary.
- **Application secrets** — `DATABASE_URL`, `CLERK_SECRET_KEY`, object-storage sidecar credentials.
- **Platform admin** — a single hardcoded admin email (`makerdantheman@gmail.com`) with
  cross-user visibility (analytics, account search, `?userId=` targeting).

## Trust Boundaries

- **Browser → API** — all requests cross this boundary; the client is untrusted. Auth is Clerk
  (`getAuth(req).userId`). Every sensitive route must establish the subject server-side.
- **API → PostgreSQL** — Drizzle parameterized queries. Raw `sql`` `` fragments must not
  interpolate untrusted strings.
- **API → Object Storage (GCS sidecar)** — signed URLs grant time-limited PUT/GET. Grants must be
  bound/consumed so clients cannot mutate already-validated objects.
- **Personal vs Shared scope** — `workspaceId == null` (owned by `userId`) vs `workspaceId` set
  (gated by `yardWorkspaceMembersTable` membership/role).
- **User vs Admin** — admin-only routes (analytics, account search) and admin override of
  workspace scope must re-verify the hardcoded admin identity via Clerk each request.

## Scan Anchors

- Production entry points: `artifacts/api-server/src/routes/*` mounted under `/api`
  (`index.ts`): `pipeyard.ts` (bulk of endpoints), `storage.ts`, `pipeyardMap.ts`,
  `pipeyardAdminAnalytics.ts`, `health.ts`.
- Core authorization helpers: `pipeyard.ts` `requireScope`, `requireRecordScope`,
  `getWorkspaceRole`, `mutateInProgressSession`, `*Scope()`; `lib/pipeyardAdmin.ts`
  (`resolvePipeyardUserId`, `authorizePipeyardOwner`, `isPipeyardAdministrator`).
- Highest-risk areas: object storage upload/serve pipeline (`lib/objectStorage.ts`,
  `routes/storage.ts`), invitation accept/role assignment (`pipeyard.ts` ~921-1135),
  private-copy cross-tenant data move (`lib/pipeyardPrivateCopy.ts`).
- Dev-only / ignore unless proven reachable: `artifacts/mockup-sandbox`, `lib/process-trace.ts`
  (gated to non-production tracing), test files (`*.test.ts`, `test/`).

## Threat Categories

### Spoofing / Improper Authentication
Clerk validates identity. The Clerk Frontend API proxy (`middlewares/clerkProxyMiddleware.ts`)
only runs in production and forwards to a fixed `frontend-api.clerk.dev` target; `x-forwarded-host`
influences only the advertised proxy URL, not the outbound destination. Invitation acceptance must
bind the invite to a currently *verified* email on the accepting account — this is enforced.

### Tampering (Object Storage)
Signed upload URLs are not bound to validated content and remain reusable for 15 minutes. Flows that
copy validated bytes to a write-protected key (photo sets, yard maps) are safe; the ordinary
count-entry upload serves the mutable signed-upload object directly. This enables post-validation
replacement of image bytes/content-type — see the recorded Object Storage finding. Guarantee:
validated uploads MUST be copied to keys with no client write grant, or grants consumed, before use;
served objects MUST force a safe content type and `X-Content-Type-Options: nosniff`.

### Elevation of Privilege / Broken Access Control
Every object lookup is scoped by `userId` (personal) or workspace membership/role (shared), and
role gating distinguishes owner/admin/member for invitations, member removal, rename, and
private-copy. Admin override re-verifies the Clerk admin identity. Create/update bodies use explicit
field whitelists (no `role`/`userId`/`workspaceId` mass assignment). No confirmed IDOR/BOLA found in
this scan.

### Injection
Drizzle parameterization is used throughout; raw `sql`` `` fragments interpolate column refs/values
through Drizzle, not raw strings. Catalog import bounds row count and field sizes.

### Information Disclosure
Admin analytics expose only bounded aggregates. Error responses avoid stack traces. Protected image
serving scopes by upload row + membership.

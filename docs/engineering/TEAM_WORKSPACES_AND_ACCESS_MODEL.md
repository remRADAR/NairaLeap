# NairaLeap — Team Workspaces and Access Model

**Workstream:** Autonomous Editorial Intelligence, Social Distribution & Team Workspaces.
**Status:** Phase A architecture deliverable (proposed migration to a role-based access model; no migration runs until implementation is approved and then never against production first).

Related: `EDITORIAL_INTELLIGENCE_AND_DISTRIBUTION_ARCHITECTURE.md` §8, `EDITORIAL_AUTOMATION_DATA_MODEL.md`, `AGENT_OPERATING_POLICIES.md` §G2.

---

## 1. Verified current access model

- Identity: Supabase Auth (`@supabase/ssr`, cookie-backed SSR session — `src/lib/supabase/server.ts`).
- Roles today: exactly two effective roles — **administrator** (`app_metadata.role === 'admin'`, verified server-side in every privileged server function: `requireAdmin()` in `src/features/editorial/server.ts:166` and `src/features/service-requests/server.ts:26`) and **customer** (any authenticated user; row ownership via `user_id`).
- Route gates: `/admin` → `getAdminAccess()` → redirect `/admin-login` (`src/routes/admin.tsx:81`); `/_authenticated` → `getCurrentUser()` → redirect `/auth` (`src/routes/_authenticated.tsx`).
- Supabase RLS exists for `service_requests` (`supabase/migrations/20260820070000…`, `20261007190000…`); the D1 path enforces ownership in server functions because D1 has no RLS — access control is therefore **always server-side function code**, which is the pattern this model extends.
- Roles are not stored as editable profile attributes; the role source is the auth claim. This must not change.

## 2. Proposed authenticated surfaces

| Surface                         | Audience                                    | Basis                                                    |
| ------------------------------- | ------------------------------------------- | -------------------------------------------------------- |
| Admin Studio + Agent Operations | Administrators and governance roles         | Existing `/admin` guard and Admin Studio shell, extended |
| Editorial Team Workspace        | Contributors, reviewers, editorial managers | New authenticated surface, separate from Admin Studio    |
| Services Operations Workspace   | Services operators and managers             | Built on the existing services portal contracts          |

## 3. Role source and enforcement

- New table `user_roles` (user id, role, scope, granted_by, granted_at, revoked_at) — see data model §5. `app_metadata.role = 'admin'` remains the administrator contract unchanged; `user_roles` adds granular roles beneath it.
- Roles are **never** read from client state or profile attributes. Every privileged server function resolves the caller's roles server-side (Supabase Auth user → `user_roles` lookup) before acting, mirroring the existing `requireAdmin()` pattern.
- Route gates call the same server-side resolvers in `beforeLoad`; a gate is UX, the server function is the boundary.
- Role grants/revocations are administrator actions, recorded with actor and timestamp; self-grant is impossible (grant endpoints require the admin claim).
- The D1 tables behind workspaces get server-function-level scoping (user/team predicates in SQL), since D1 has no RLS; the Supabase-side tables keep RLS with matching policies.

## 4. Permission matrix

Legend: **F** = full, **O** = own-objects only, **R** = read, **—** = none. Agents are service identities resolved through the same `user_roles` mechanism (role rows bound to agent identities, not humans).

| Capability                                                     | Admin | Editorial contributor | Editorial reviewer | Editorial manager | Social manager | Services operator          | Services manager | Agents A/B                     | Agent C | Agent D      | Agent E                    |
| -------------------------------------------------------------- | ----- | --------------------- | ------------------ | ----------------- | -------------- | -------------------------- | ---------------- | ------------------------------ | ------- | ------------ | -------------------------- |
| Editorial article create (draft)                               | F     | F                     | —                  | F                 | —              | —                          | —                | —                              | F       | —            | —                          |
| Editorial article edit own draft                               | F     | O                     | —                  | F                 | —              | —                          | —                | —                              | F       | —            | —                          |
| Editorial article edit any draft                               | F     | —                     | —                  | F                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Submit for review                                              | F     | F                     | —                  | F                 | —              | —                          | —                | —                              | F       | —            | —                          |
| Review decision (approve/reject + feedback)                    | F     | —                     | F                  | F                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Schedule article (post-gate)                                   | F     | —                     | —                  | F                 | —              | —                          | —                | —                              | F*      | —            | —                          |
| Publish/unpublish/archive/delete (existing bulk + per-article) | F     | —                     | —                  | F**               | —              | —                          | —                | —                              | —       | —            | —                          |
| Category management                                            | F     | —                     | —                  | F                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Homepage settings / ads                                        | F     | —                     | —                  | —                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Source registry view                                           | F     | —                     | R                  | R                 | —              | —                          | —                | F                              | —       | —            | —                          |
| Source registry approve/activate                               | F     | —                     | —                  | —                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Verification queue decide                                      | F     | —                     | F                  | F                 | —              | —                          | —                | B (automated decisions per B1) | —       | —            | —                          |
| Editorial review queue decide                                  | F     | —                     | F                  | F                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Social account connect/disconnect                              | F     | —                     | —                  | —                 | F              | —                          | —                | —                              | —       | —            | —                          |
| Social publishing monitor view                                 | F     | —                     | —                  | R                 | F              | —                          | —                | —                              | —       | F (own jobs) | —                          |
| Social manual-handoff package view                             | F     | —                     | —                  | R                 | F              | —                          | —                | —                              | —       | F            | —                          |
| Service request queue (existing admin view)                    | F     | —                     | —                  | —                 | —              | R***                       | F                | —                              | —       | —            | R (scoped, E1)             |
| Service request status update                                  | F     | —                     | —                  | —                 | —              | O (assigned)               | F                | —                              | —       | —            | —                          |
| Internal service notes                                         | F     | —                     | —                  | —                 | —              | O (assigned)               | F                | —                              | —       | —            | —                          |
| Customer PII (restricted access)                               | F     | —                     | —                  | —                 | —              | R (assigned requests only) | F                | —                              | —       | —            | R (sanctioned fields only) |
| Team management (assign roles)                                 | F     | —                     | —                  | —                 | —              | —                          | R                | —                              | —       | —            | —                          |
| Agent configuration (schedules, pause/resume, emergency stop)  | F     | —                     | —                  | —                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Agent policy management                                        | F     | —                     | —                  | —                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Audit logs view                                                | F     | —                     | —                  | —                 | —              | —                          | —                | —                              | —       | —            | —                          |
| Reader statistics (admin dashboard)                            | F     | —                     | —                  | —                 | —              | —                          | —                | —                              | —       | —            | —                          |

\* Agent C schedules only after the stage-4 human gate. \*\* Editorial manager publishing uses the existing admin-guarded paths only after the administrator explicitly extends those guards to the manager role; until then publishing stays admin-only. \*\*\* Services operators see only requests assigned to them or their team.

Isolation boundaries (hard rules):

1. Editorial contributors/reviewers/managers **cannot** read or write service-request data; services staff **cannot** read or write editorial data. Role checks are per-surface, server-side.
2. Services staff never inherit Admin Studio access; the Admin Studio guard keeps requiring the admin claim (or an explicitly granted governance role, decided by administrators).
3. Agents get only their matrix column — never a superset "because they operate within NairaLeap".
4. Agent E's read scope is the narrowest sanctioned field set of the services contract, never whole request payloads.

## 5. Editorial Team Workspace design

Separate authenticated portal (new route tree, existing auth):

- Contributor login → workspace home: my drafts, submissions, feedback.
- Article creation and draft editing using the existing article field semantics (`saveEditorialArticle` shape: title, excerpt, body, categories from `editorial_categories`, tags, approved image).
- Category selection limited to existing categories; no category creation for contributors.
- Approved image selection from rights-verified assets only.
- Preview before submission (same preview validation as Agent C).
- Publication-time **request**: the contributor proposes a time; it is stored as a request, and actual scheduling/publishing follows the validation and permission workflow (reviewer/manager approval → existing scheduling contract). A proposal is never itself a schedule.
- Submit-for-review workflow with reviewer feedback threads, revision history (append-only revisions), and submission status (`draft → in_review → changes_requested → approved → scheduled-requested`).
- Contributors hold **no public publishing permissions** anywhere in the system.

## 6. Services Operations Workspace design

Separate internal portal on the existing services portal contracts (inspect-then-extend; no duplicate records):

- Team dashboard (assignment load, SLA-ish aging, escalations).
- Assigned service requests with the existing statuses (`submitted/in_review/resolved/rejected`) and updates through sanctioned server functions wrapping `src/lib/nairaleap-d1.ts`.
- Customer information with restricted access: only the fields the assigned operator needs, resolved server-side per assignment.
- Service catalogue view (read from the existing catalogue modules), request history, internal notes, team assignments, escalations, activity tracking, reporting.
- No new customer or service-request tables; no duplicate services portal; existing intake flows untouched.

## 7. Session security, CSRF, quotas, audit

- Sessions remain Supabase cookie sessions; workspace routes sit behind server-verified gates; no role data trusted from the client.
- Mutations are server functions with Zod validation (existing pattern); role re-check inside every handler — a valid session is never sufficient without the surface role.
- CSRF posture: server functions accept the platform's same-origin POST model; workspace cookies stay `HttpOnly`/`Secure`/`SameSite` per Supabase SSR defaults; any new cookie follows the same rules.
- API quotas: per-role and per-agent rate limits on write endpoints (policies G6); workspace actions are quota-bound to prevent runaway automation or abuse.
- Audit: role grants/revocations, review decisions, publish/schedule actions, social connection changes and service-request mutations all append audit records with actor, action, object, timestamp (policies G1).

## 8. Migration proposal (additive, staging-first)

1. Add `user_roles` + audit table migration (D1 staging; matching Supabase RLS for the Supabase-path tables).
2. Add server-side role resolver used by all new server functions; leave `requireAdmin()` untouched for existing admin endpoints.
3. Introduce workspace routes and server functions behind the new resolver; existing endpoints keep their guards.
4. Extend boundary audits (`audit:leapbot-boundaries` style) with workspace isolation checks: contributor↔services isolation, agent least-privilege, no role from client state.
5. Never apply against production before the release gate (issue #16) opens the deployment window; staging/preview only.

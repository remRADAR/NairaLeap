# NairaLeap — Autonomous Editorial Intelligence, Social Distribution & Team Workspaces

**Phase A — Architecture Discovery (read-only). No implementation is authorised by this document.**

**Workstream:** Mistral Vibe leads implementation; Manus independently reviews architecture, integrations, security and verification evidence.

**Verdict:** **A — ARCHITECTURE APPROVED FOR IMPLEMENTATION**, conditional on:

1. Administrator review of this architecture, the risk register and the implementation sequence.
2. A completed Manus independent review (`MANUS_REVIEW_PACKAGE_NAIRALEAP_EDITORIAL_AUTOMATION.md` — findings section is intentionally empty until Manus records evidence-backed findings; approval must not be claimed without that evidence).
3. Shadow-mode-first sequencing exactly as ordered in `EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md` (stages 0–3 are shadow-mode; autonomous publishing is a later, separately gated stage).

**Subordination:** This workstream is subordinate to the open release gate in issue #16 ("Post-merge verification gate: deploy Worker and sunset Supabase") and to the existing engineering governance in `DEVELOPMENT_HANDOFF.md`. No production deployment and no production schema change is authorised by this workstream. Unresolved regression work (legacy `cypress/e2e/service-navigation.cy.ts` failures; Prettier blockers in `src/features/*/types.ts`) is not this workstream's scope and must not be interrupted.

---

## 1. Mission

Design and prepare — not build — an autonomous editorial and media-distribution subsystem inside the existing NairaLeap platform:

1. Autonomous News Scout and Scraper Agent (A).
2. Independent News Verification and Qualification Agent (B).
3. Editorial Writing and Scheduling Agent (C).
4. Social Creative and Distribution Agent (D).
5. Editorial Team Workspace.
6. Services Operations Team Workspace.
7. Central Agent Operations and Governance Centre inside the existing Admin Studio.
8. Optional Services Operations Assistant (E), read-only.

These are independent operational components coordinated through a shared, governed automation architecture. The objective is an autonomous news discovery, original article production, scheduled publishing and multi-platform distribution operation that **belongs to NairaLeap** and extends its real contracts — it must never become a second CMS or a duplicate services portal.

## 2. Absolute constraints (inherited, restated for this workstream)

- No production deployment. No production schema changes.
- No unapproved credentials or permission changes.
- No bypassing existing editorial server functions or authorisation rules.
- No second CMS. No duplicate services portal.
- No unrestricted autonomous publishing (human gates + shadow mode first).
- No unauthorised third-party content or image reproduction.
- No fabricated API capabilities; no fabricated verification results.

## 3. Verified current-state map (evidence, not assumption)

All statements below were verified against the repository at `main @ 4aeadff`. File references are `path:line` where useful.

### 3.1 Runtime and deployment

| Fact                                                                                                                                                                 | Evidence                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| TanStack Start + React 19 + TypeScript + Vite 8 + Tailwind v4, deployed as a Cloudflare Worker via nitro (`cf:deploy` = `vite build && npx nitro deploy --prebuilt`) | `package.json` scripts and dependencies                             |
| Worker entry with `fetch` and `scheduled` handlers; `scheduled` publishes due articles                                                                               | `src/server.ts:44-72`                                               |
| Cron trigger `*/5 * * * *`, `nodejs_compat`, `observability.enabled = true`, `compatibility_date 2026-11-09`                                                         | `wrangler.jsonc`                                                    |
| D1 binding `NAIRALEAP_DB` (database `nairaleap-data`), migrations dir `cloudflare/migrations`                                                                        | `wrangler.jsonc`; `cf:d1:migrations:*` scripts                      |
| Supabase Auth remains the identity provider during the migration phase                                                                                               | `cloudflare/migrations/0001_service_requests.sql` header; issue #16 |

### 3.2 Persistence (D1 `NAIRALEAP_DB`)

Migrations `0001`–`0006` define:

- `service_requests` — id TEXT PK, user_id (Supabase auth.users UUID as text), service_id, schema_version, status check `('draft','submitted','in_review','resolved','rejected')`, submitted_payload JSON text, `idempotency_key` with `UNIQUE (user_id, idempotency_key)`, source check `('portal','admin','integration')` (`0001_service_requests.sql`).
- `editorial_articles` — id TEXT PK, **slug TEXT UNIQUE**, title, date_label, category/category_id/category_path (+ `category_ids`/`category_paths` JSON since 0004), tags JSON, excerpt, content, source_url, image, author, status check `('draft','scheduled','published')` (recreated in 0003), publish_at, created_at, updated_at, archived_at/deleted_at soft-lifecycle timestamps (0006) (`0002`, `0003`, `0004`, `0006`).
- `editorial_categories` — id INTEGER PK, name, slug, parent, count, path JSON, source `('wordpress','studio')` (`0002`).
- `editorial_settings` (key/value), `editorial_ads` (top/bottom slots) (`0002`).
- `editorial_article_views` — slug PK, views counter (`0005`).

Code-level access is centralised in two repository modules:

- `src/features/editorial/d1.ts` — every article read by studio and public site uses one column projection (`ARTICLE_COLUMNS`, d1.ts:100); lifecycle SQL buckets (`LIFECYCLE_SQL`, d1.ts:161) whose precedence **must stay in step with** `getStudioArticleLifecycle` (studio.ts:34, trashed > archived > published > scheduled > draft); bulk actions run one prepared statement per slug because "D1 has no multi-statement transaction helper in this stack" (d1.ts:411); D1's 100-bound-parameter cap is handled by chunked lookups (CHUNK = 90, d1.ts:340); `publishDueEditorialArticles` (d1.ts:520) is the sole scheduled-publication primitive.
- `src/lib/nairaleap-d1.ts` — service-request reads/updates with the same `__env__.NAIRALEAP_DB` binding pattern.

### 3.3 Editorial contracts (the ones agents must use — never bypass)

- `saveEditorialArticle` (server.ts:474) is the single admin write path: Zod-validated (`articleInput`: title ≤240, excerpt ≤5,000, content ≤500,000, tags ≤50×240, image ≤1.5M), `requireAdmin()` first, slug generation, scheduled-time validation ("must be in the future", server.ts:517-524), archive-flag semantics on publish (server.ts:537-545), `upsertEditorialArticle` on conflict by slug.
- `runEditorialBulkAction` (server.ts:627) is the one endpoint for publish/unpublish/archive/unarchive/delete/restore/retag; delete/archive/retag materialise imported slugs first (`materializeImportedSlugs`, server.ts:170) so bulk actions can reach legacy rows; per-slug results (`updated`/`skipped`) are reported, never silently swallowed.
- Publication today = the row's `status` flag flipping to `published`, either by admin save, bulk action, or the cron sweep `publishDueEditorialArticles` (status `scheduled` and `publish_at <= now`, not archived, not deleted). **There is no `article.published` event and no outbox — social distribution triggered off "scheduled" would fire before real publication.** This is the core integration gap the outbox design in §6 closes.
- Public reads merge three sources: live WordPress fetch capped at 24 posts with a 4-second timeout that falls back to the static archive (`getWordPressPosts`, server.ts:84), the static 3,688-post archive (`src/data/wordpressEditorial.ts`, ~22.9 MB), and D1 studio overrides (`mergePublishedArticles`, server.ts:112). Archived stories stay readable by direct URL but drop out of listings; trashed ones 404 (`getEditorialPostBySlug`, server.ts:158).
- Images: 385 local CMS assets under `public/editorial/cms/`, 434 verified featured-image mappings; missing images get a deterministic fallback (`src/features/editorial/images.ts`). **No licence/attribution records exist anywhere.**
- Reader stats (`editorial_article_views`) are admin-dashboard-only since commit 4be89e5.

### 3.4 Authentication and authorisation

- Identity: Supabase Auth via `@supabase/ssr` cookie-backed session (`src/lib/supabase/server.ts`); publishable-key client only, "never use this fallback for a secret key" (server.ts comment).
- Role source: `app_metadata.role === 'admin'` claim, checked **server-side inside every privileged server function** (`requireAdmin` in `src/features/editorial/server.ts:166` and `src/features/service-requests/server.ts:26`) — not from client state, not from profile rows.
- Route guards: `/admin` `beforeLoad` → `getAdminAccess()` redirect to `/admin-login` (`src/routes/admin.tsx:81-85`); `/_authenticated` `beforeLoad` → `getCurrentUser()` redirect to `/auth` (`src/routes/_authenticated.tsx`).
- There is **one** privileged role today (`admin`) and one authenticated customer role. The team-workspace roles in §8 are a new, additive role source (`user_roles`) — they must not weaken the existing admin contract.

### 3.5 Services portal contracts

- `service_requests` is owned by the existing portal: dual-path persistence (D1 when bound, Supabase otherwise), idempotency via `UNIQUE (user_id, idempotency_key)`, statuses `submitted → in_review → resolved | rejected`, admin queue with SQL paging, filters, sort, CSV export and status updates (`src/features/service-requests/server.ts`).
- Feature modules that own intake semantics: `service-intake`, `question-engine`, `request-blueprint-engine`, `service-intelligence-catalog`, `workflow-orchestrator`, `navigation-agent`, `agriculture`.
- Boundary audits already exist and must keep passing: `audit:leapbot-boundaries`, `audit:leapbot-workflow-boundaries`, `audit:service-intake`, `audit:intake` (package.json scripts).

### 3.6 Admin Studio and design system

- `/admin` is a 2,601-line route with two workspaces (**Website** / **Service Portal**), views `overview | homepage | articles | categories` (website) and `overview | services | requests` (portal) plus a shared `plugins` System view (`src/routes/admin.tsx:89-96, 225-249`).
- Design system: 60 shared components under `src/components/ui` (Radix + shadcn conventions, `BrandButton`, `GlassCard`, `Container`, `PageTransition`, `Reveal`), brand palette used consistently (`#21142f` header, `#7a2ce2`/`#c8a7ff` accents, `#f2ebff` active nav). Agent Operations must reuse these; no parallel design system.
- Cypress suites cover admin article archive/delete/edit, studio, homepage, brand/auth, portal flows. Known unrelated failures: legacy `service-navigation.cy.ts` targets the old portal homepage (24 runtime failures, documented in `DEVELOPMENT_HANDOFF.md`).

### 3.7 Discovery records note

The assignment asked to read the "Phase 6, 7 and 8 records". No records with those identifiers exist anywhere in the repository or its history at `4aeadff` (verified by search across the working tree and all commits touching `DEVELOPMENT_HANDOFF.md`). The nearest governing records are the D1 migrations 0001–0006, the handoff checkpoints dated 2026-10-04 → 2026-10-07, and issue #16. This gap is recorded honestly rather than papered over; it does not block discovery because every contract the subsystem extends is verified directly from code above.

## 4. How the subsystem extends the platform (integration principles)

1. **One CMS.** Agents write articles exclusively through the established editorial repository path (`saveEditorialArticle` semantics, `upsertEditorialArticle`, `editorial_articles`). No new article store, no parallel rendering pipeline. The static-archive merge behaviour is preserved untouched.
2. **One services portal.** The Services Operations Workspace reads and updates the existing `service_requests` rows through new server functions that call the existing D1 repository helpers (`src/lib/nairaleap-d1.ts`). No new customer or request tables.
3. **One identity and role source.** Supabase Auth stays. A new `user_roles` table (data model §5 of `EDITORIAL_AUTOMATION_DATA_MODEL.md`) adds granular roles; `app_metadata.role = 'admin'` remains the administrator contract exactly as it is.
4. **Human gates before autonomy.** Agents A/B may run in shadow mode early (write nothing public); Agent C writes only drafts/review-queue items until stage 4; Agent D never writes to a social platform before the capability registry marks that account `DIRECT_PUBLISH_READY` with evidence.
5. **Publication is an event, not a flag flip.** §6 introduces an outbox so downstream automation reacts to _confirmed_ publication only.
6. **Cloudflare-first, smallest reliable combination.** One Worker (the existing one) gains queue consumers and additional cron schedules; Cloudflare Queues for agent job distribution; D1 for state; R2 for media; Workers secrets for credentials. Separate deployments only if a runtime/security boundary demands it (see §7).
7. **Governed from the existing Admin Studio.** Agent Operations is a new Admin Studio section reusing the existing guard, navigation and design system.

## 5. Agent architecture (A–E)

Each agent is an independent logical component with its own identity, least-privilege permission set, schedule, enable/pause control, durable job state, retry/recovery behaviour, execution history, error reporting, resource limits and an emergency stop. Logical separation is mandatory; a shared runtime is acceptable.

### 5.1 Agent A — News Scout & Scraper

- Wakes on configurable schedules (Cloudflare cron + queue-driven fetch jobs).
- Discovers candidate stories from an **administrator-controlled source registry**: each registered source carries origin, fetch method, active state, topic classification, reliability assessment, usage policy and crawl limits. Agent A may _recommend_ new sources; activation requires administrator approval (a registry row enters `proposed` state and is inert until approved).
- Uses only permitted feeds, APIs, sitemaps and compliant extraction; honours per-source crawl limits; records publication timestamps and canonical URLs.
- Extracts news metadata and factual evidence into candidate records; classifies stories against **existing NairaLeap categories** (`mergeCategories` output — WordPress-seeded plus studio categories, `editorial_categories`); detects duplicates and previously published stories (slug/canonical/cluster checks); clusters different reports of the same event.
- Submits candidates to Agent B; maintains source-health records (last fetch, error rates, robots/ToS notes).
- Never writes to `editorial_articles`.

### 5.2 Agent B — News Verification & Qualification

- Independently examines every candidate before it can enter the automated publication pipeline.
- Validates: factual-claim accuracy, source credibility, independent corroboration, names/dates/numbers/locations, attribution and quotations, duplicate coverage, Nigerian relevance, copyright and image-use status, editorial sensitivity, missing or conflicting information.
- Emits structured decisions: **QUALIFIED | REVIEW_REQUIRED | REJECTED**, each with retained evidence and a written explanation. **A numerical confidence score is never treated as proof of truth.**
- Human review is required by default for sensitive categories and for materially disputed claims (policy detail in `AGENT_OPERATING_POLICIES.md`).
- Writes only to its own tables (candidates, evidence, decisions); never publishes.

### 5.3 Agent C — Editorial Writing & Scheduling

- Integrates with the existing article-writing implementation and generates **original** articles: headline, introduction, structured body, excerpt; actual NairaLeap category IDs from `editorial_categories`; appropriate tags and SEO metadata; authorised featured images with stored licence/attribution metadata.
- Creates articles through the established editorial repository contract (the `saveEditorialArticle` shape and `upsertEditorialArticle` persistence — as `draft` or `review` items per stage; scheduled only after the human gate in stage 4).
- Validates article previews before submission; records agent execution metadata and per-article source provenance (source links retained; original reporting credited).
- Target: ten qualified articles per day across configurable publication slots in **Africa/Lagos** time. Quality takes priority over the numeric target — if qualified content is insufficient, publish fewer.
- Never bypasses editorial server functions or authorisation rules; never republishes other publishers' full articles with superficial rewriting (rights policy §9).

### 5.4 Agent D — Social Creative & Distribution

- Triggers **only** from a confirmed `article.published` event (§6) — never from scheduling.
- Generates platform-specific creative per connected account using only the approved headline, summary, public URL and rights-cleared featured image; distinct copy/format per platform (Instagram Stories, Facebook Pages, X, LinkedIn, Threads, TikTok, other eligible platforms).
- Implements independent platform adapters behind one standard interface, each owning authentication, media preparation, publishing, rate-limit management, retries and publication verification.
- Maintains a capability registry per connected account with states `NOT_CONNECTED | CONNECTED | AUTH_REQUIRED | APP_REVIEW_PENDING | DIRECT_PUBLISH_READY | MANUAL_HANDOFF | DISABLED` (full matrix in `SOCIAL_PLATFORM_CAPABILITY_MATRIX.md`). Default is `MANUAL_HANDOFF`. Direct publication requires documented, evidenced platform capability; **never claims direct publication a network does not support; never bypasses app review, OAuth or developer requirements.**
- A failed platform must not block successful ones: independent per-platform jobs, per-delivery results, independent retries and dead-letter handling.

### 5.5 Agent E — Services Operations Assistant (optional, scoped)

- Evaluated as a read-only assistant over authorised services-portal data (existing `service_requests` contracts and service catalogue).
- Must not access editorial records or administrative capabilities merely because it operates within NairaLeap; its permission set is separate and minimal (see `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`).
- Deployed only if the services team confirms usefulness; otherwise dropped without residue.

## 6. Article publication event architecture (outbox)

Problem verified in §3.3: today `status = 'scheduled'` plus time passing is what makes an article public, and nothing records the transition as an event. Design:

1. `article_published_outbox` rows are inserted **in the same code path that confirms publication** — the cron sweep `publishDueEditorialArticles` and the admin publish paths (bulk publish and per-article publish) each append an outbox row after the `status = 'published'` transition succeeds. Scheduling alone writes nothing.
2. Event payload: `article_id`, `slug`, `revision`, `public_url`, `published_at`, permitted asset references (image reference + licence record id). No article body in the event.
3. The social engine consumes the event (Cloudflare Queue backed by the outbox dispatcher) and fans out independent platform jobs.
4. Idempotency: outbox row id = `(slug, revision)`-derived event id; consumers dedupe on it so at-least-once delivery cannot double-post. A platform job that already succeeded is never re-dispatched for the same event id.
5. Each delivery result is recorded per platform job; retries are independent with exponential backoff and a dead-letter state surfaced in the Social publishing monitor.
6. A failed platform never blocks other platforms (fan-out isolation), and a failed social job never blocks the article itself.

## 7. Autonomous execution infrastructure (Cloudflare-first)

Chosen combination (smallest that satisfies §5's requirements):

| Concern          | Choice                                                                                                                                         | Rationale (verified against repo)                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Compute          | Existing Worker (`src/server.ts`) extended with `queue()` consumer and additional `scheduled` handlers                                         | The Worker pattern, `nodejs_compat` and observability already exist; one deployment preserves the release gate             |
| Scheduling       | Cron Triggers (existing 5-minute sweep retained untouched; agent crons added separately, configurable)                                         | `wrangler.jsonc` `triggers.crons`                                                                                          |
| Job distribution | Cloudflare Queues                                                                                                                              | Durable, retried delivery between agents; fits the outbox consumer in §6                                                   |
| State            | D1 (`NAIRALEAP_DB`) via new additive migrations (shadow of existing migration discipline)                                                      | Existing repository modules centralise access; no new database                                                             |
| Media            | R2                                                                                                                                             | Featured/social media with licence records; keeps the 1.5M-character inline image ceiling from becoming the norm           |
| Secrets          | Workers secrets only                                                                                                                           | Supabase publishable keys stay as-is; all OAuth/API credentials in secret storage, never in code, logs, or ordinary tables |
| Observability    | Existing `observability.enabled` + structured JSON logs (pattern already used in `src/server.ts` scheduled handler) + execution-history tables | No new observability stack                                                                                                 |

Every agent gets: independent identity (its own queue/consumer + execution-record namespace), least-privilege permissions (its own role row in `user_roles`, checked server-side), configurable schedules, enable/pause control (agent configuration rows the Admin Studio toggles), durable job state, retry/recovery, execution history, error reporting, rate/API limits and an **emergency stop** (a global pause flag checked by every consumer before doing work; see policies doc).

Separate deployments are **not** proposed initially. They become justified only if a boundary demands it: e.g. Agent D's OAuth token handling isolated from the public site, or a runaway scraper needing its own resource ceiling. The implementation plan sequences that decision as an explicit checkpoint, not a default.

## 8. Editorial Team Workspace and Services Operations Workspace

Summarised here; full model in `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`.

- **Editorial Team Workspace** — separate authenticated writing portal: contributor login, article creation, draft editing, category selection (existing categories only), approved image selection, preview, publication-time _request_, submit-for-review, reviewer feedback, revision history, submission status. Contributors never hold public publishing permissions; a proposed publication time is data, and actual scheduling follows the validation and permission workflow. All permission checks server-side.
- **Services Operations Workspace** — separate internal portal on top of the existing services portal contracts: team dashboard, assigned requests, customer information with restricted access, catalogue, request history, internal notes, assignments, escalations, activity tracking, reporting. No duplicate customer or request records; service staff never inherit Admin Studio access.
- **Central Agent Operations Centre** — extends the existing Admin Studio with a dedicated section (agent overview, source registry, discovery history, validation queue, article automation, editorial calendar, social connections, publishing monitor, editorial review queue, team management, agent permissions, scheduling configuration, policy management, audit logs, failure alerts, pause/resume) preserving existing navigation and design-system standards.

## 9. Editorial originality and media rights

- The editorial agent produces **original reporting and synthesis from verified facts**; it identifies sources and links to original reporting. It is not an article spinner and must not republish other publishers' full articles with superficial rewriting.
- Third-party photographs are never reused automatically. Each asset carries licence/attribution records (`asset_licence_records`, data model §5); where rights cannot be verified the image is held for manual review and the article ships with fallback artwork or no image.
- Article and social assets retain their rights and attribution records end-to-end; potentially infringing content is flagged before publication (verification gate in Agent B; pre-publish check in Agent C and the social variant builder).

## 10. Risk register (top risks; mitigations cross-referenced)

| #   | Risk                                                                                       | Likelihood | Impact | Mitigation                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------ | ---------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Social platform capability assumptions wrong (API limits, app review)                      | High       | High   | Capability matrix with evidence requirement; default `MANUAL_HANDOFF`; no fabricated capabilities (`SOCIAL_PLATFORM_CAPABILITY_MATRIX.md`)          |
| R2  | Duplicate/multi-published articles from outbox redelivery                                  | Medium     | High   | Idempotency keys on outbox + platform jobs; per-delivery records (§6)                                                                               |
| R3  | Copyright/licence violation in article or social media                                     | Medium     | High   | Rights policy §9; licence records; hold-for-review default; pre-publish flagging                                                                    |
| R4  | Autonomous publishing before verification gates are trusted                                | Medium     | High   | Shadow-mode stages 0–3; human gate stage 4; per-stage exit criteria (`EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md`)                                 |
| R5  | Role/permission drift weakens the existing admin contract                                  | Medium     | High   | Additive `user_roles`; admin claim unchanged; server-side checks only; boundary audits extended (`TEAM_WORKSPACES_AND_ACCESS_MODEL.md`)             |
| R6  | D1 limitations (no multi-statement transactions, 100-param bind cap) break agent workflows | Medium     | Medium | Per-slug/per-job patterns already proven in d1.ts; chunked lookups; queue-based job state rather than long transactions                             |
| R7  | Cron/queue overlap causes duplicate agent runs                                             | Medium     | Medium | Idempotent job design; execution-history dedupe; staggered schedules                                                                                |
| R8  | Secret leakage via logs or client bundle                                                   | Low        | High   | Secrets only in Workers secrets; token redaction rules in policies doc; audit checks in test strategy                                               |
| R9  | Competing CMS / duplicate services data structures emerge                                  | Low        | High   | Integration principles §4; review checklist in Manus package; boundary audits                                                                       |
| R10 | Workstream disrupts unresolved regression work or the #16 release gate                     | Medium     | Medium | No production deploys; additive migrations only in staging; CI stays green; regression suites left to their owners                                  |
| R11 | Agent runaway cost/quota exhaustion                                                        | Medium     | Medium | Per-agent rate limits and crawl caps; quotas in policies; monitor + alert in Agent Operations                                                       |
| R12 | Verification quality insufficient (fabricated or lazy verification)                        | Medium     | High   | Structured evidence retention; no confidence-score-as-proof rule; sensitivity-based mandatory human review; Manus scrutiny of verification evidence |

## 11. What Phase A deliberately did not do

No implementation code, no migrations, no credentials, no schema changes, no platform sign-ups, no production configuration. Everything above is design + verified evidence. Implementation begins only after the three conditions in the Verdict are met, following `EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md` stage order.

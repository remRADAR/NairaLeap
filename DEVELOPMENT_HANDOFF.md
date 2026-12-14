# NairaLeap — Continuity Checkpoint

**Checkpoint date:** 2026-10-04
**Current branch:** `main`
**Current pushed commit:** `2ee121e feat: migrate full WordPress editorial archive`
**Remote state:** `origin/main` is synchronized and the working tree is clean.

## Implementation & build completion mandate — 2026-12-14 (Mistral Vibe)

Three independently reviewable workstreams were implemented; **nothing is merged, deployed, or
independently approved**. Full evidence: `docs/engineering/NAIRALEAP_IMPLEMENTATION_AND_BUILD_COMPLETION_REPORT.md`
and `docs/engineering/NAIRALEAP_BASELINE_REPORT.md`.

- **Admin Studio Cypress (PR #28, `remediation/cypress-admin-studio @ e129b57`)** — root cause
  was client-side notice clobbering in `src/routes/admin.tsx` (sync effect + `resetEditor`
  overwrote save/delete messages); fixed in place; CI run `49402198198` green on the final
  commit. Do not re-diagnose production schema drift; the earlier hypothesis is superseded.
- **Phase B governance hardening (PR #29, `mistral/phase-b-governance-hardening`)** — FB-01
  through FB-08 closed on top of `remediation/phase-b-governance @ 4dd24c0`. **Runtime defect
  found and fixed:** 0008's partial unique idempotency indexes were unusable as upsert conflict
  targets (SQLite rejects them), so every idempotent append would have failed on D1; 0008 now
  uses full unique indexes with `DROP INDEX IF EXISTS` self-healing. New isolated-D1
  integration suite: `scripts/agent-operations.d1.test.ts` (35 tests pass with the unit suite).
  FB-09 closure matrix is §C of the completion report. Awaiting independent review.
- **Editorial Intelligence foundation (PR #30, `mistral/editorial-intelligence-foundation`,
  based on `main @ 4aeadff`)** — additive migration `0009` (number reserved after Phase B's
  0007/0008): source registry with approval gating, discovery/dedup, verification states,
  revisions, attribution, rights/licence metadata, publication outbox structure; plus
  `docs/engineering/EDITORIAL_PUBLICATION_EVENT_DESIGN.md` covering all three verified
  publication paths. No emitter/consumer, no scraping, no publishing, no distribution.
- **Explicitly not done (unauthorized):** merge to `main`, production deployment or migration,
  credential/permission changes, agent activation, Phase C. PRs #26 and #27 untouched.

## Editorial Intelligence & Distribution workstream — relationship to the recovery programme

Phase A (architecture discovery) for the new **Autonomous Editorial Intelligence, Social Distribution & Team Workspaces** subsystem is complete on branch `vibe/editorial-intelligence-phase-a-19bacc` (base: `main @ 4aeadff`). Deliverables live under `docs/engineering/`:

- `EDITORIAL_INTELLIGENCE_AND_DISTRIBUTION_ARCHITECTURE.md` — verified current-state map, agents A–E, publication outbox, Cloudflare-first infrastructure, risk register. **Verdict: A — APPROVED FOR IMPLEMENTATION**, conditional on (1) administrator review, (2) a completed Manus independent review (findings section intentionally empty until Manus records evidence), and (3) shadow-mode-first sequencing per the implementation plan.
- `AGENT_OPERATING_POLICIES.md`, `SOCIAL_PLATFORM_CAPABILITY_MATRIX.md`, `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`, `EDITORIAL_AUTOMATION_DATA_MODEL.md`, `EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md`, `EDITORIAL_AUTOMATION_TEST_STRATEGY.md`.

Relationship to the existing programme:

- **Subordinate to the release gate.** Issue #16 ("Post-merge verification gate: deploy Worker and sunset Supabase") governs every deployment; this workstream authorises **no production deployment and no production schema change**. Its migrations are additive and staging-first.
- **No interruption of unresolved regression work.** The legacy `cypress/e2e/service-navigation.cy.ts` failures and the Prettier blockers in `src/features/*/types.ts` remain owned by their own checkpoints; Phase A's tests preserve, and do not repair, them.
- **No duplicated ownership.** The subsystem writes articles only through the established editorial repository path (`src/features/editorial/d1.ts` + `saveEditorialArticle`) and touches service requests only through `src/lib/nairaleap-d1.ts` — no second CMS, no duplicate services portal. Supabase Auth remains the identity provider; the existing 5-minute cron contract in `src/server.ts` is regression-locked.
- **Discovery note.** The assignment referenced "Phase 6, 7 and 8 records"; no records with those identifiers exist in the repository or its history at `4aeadff`. The governing records for discovery were the D1 migrations 0001–0006, the handoff checkpoints below, and issue #16.
- **Do not begin implementation** from this handoff: implementation starts only after the three verdict conditions are met, following `docs/engineering/EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md` stage order (stages 0–3 are shadow-mode; autonomous publishing is a separately gated later stage).

## What is complete

The NairaLeap repository now contains the full published WordPress editorial migration from the public CMS API at `https://nairaleap.ct.ws/wp-json/`.

The migration includes **3,688 published posts**, with their IDs, unique slugs, titles, dates, category hierarchy, tags, excerpts, HTML content, and original WordPress source links. The previous 600-post snapshot has been replaced by the complete normalized dataset in `src/data/wordpressEditorial.ts`.

The available CMS media has also been resolved and stored locally under `public/editorial/cms/`. There are **385 unique media records and 385 local image files**. The source assigns featured media to **434 posts**, and all 434 post-to-image mappings were verified. The remaining **3,254 posts have `featured_media: 0` in the source CMS**, so no original featured image exists for those posts; the archive uses its visual fallback treatment for them.

A repeatable migration utility is available at `scripts/import-wordpress-migration.py`. It expects the browser-exported source files in `/home/ubuntu/Downloads/`:

- `nairaleap-wordpress-posts.json`
- `nairaleap-wordpress-categories.json`
- `nairaleap-wordpress-tags.json`
- `nairaleap-wordpress-media.json`

The source host applies a browser JavaScript challenge to some direct command-line API requests. If the migration is refreshed, use the sandbox browser to export the WordPress API JSON first, then run the migration script with low media concurrency.

## Routes and UI state

- `/` — Blogsy-inspired editorial homepage.
- `/articles` — paginated editorial archive, now displaying **3,688 stories**.
- `/articles/$slug` — article detail route with migrated HTML body, image when available, tags, date, category path, source link, and next-story navigation.
- `/services` — existing NairaLeap service portal.
- `/services/$service`, `/auth`, `/dashboard`, `/requests`, and onboarding routes — existing portal flows.

The homepage heading **“What is shaping Nigeria today”** was removed.

The portal logo links to `/services`, and the portal menu includes a Blog link back to `/`. The blog header has the standalone Nairaleap wordmark on the left. The right-side control order is:

1. dark/light mode toggle
2. menu button and dropdown
3. search button

## Important bug fixes included

The article archive parent route previously rendered over the dynamic article child route, causing article clicks to show the archive instead of the article body. `src/routes/articles.tsx` now yields to `<Outlet />` for `/articles/$slug`, and article detail rendering is confirmed working in the preview.

The homepage and article detail routes were rebuilt and checked after the full migration.

## Verification completed

- `npx tsc --noEmit` passed.
- `npm run build` passed.
- `git diff --check` passed.
- Source integrity: 3,688 posts, 3,688 unique slugs, no empty source titles, no empty source content.
- Featured-image integrity: 434 source assignments, 0 missing media records, 0 missing local media files, 0 missing generated mappings.
- Archive preview shows `3688 stories`.
- Representative article detail page returns HTTP 200 and renders the full article body.
- Every one of the 3,688 article URLs returned HTTP 200 in the final route smoke test. Twelve automated title-content checks were false negatives caused by HTML entity normalization (`&#038;`, `&#8230;`, etc.); manual inspection confirmed those routes rendered correctly.

Preview used for the final local verification:

`https://4173-i46f0ywj4tr92urlbfpah-9057d539.us1.manus.computer/`

## Source-of-truth notes

The CMS homepage is a public coming-soon page, but the WordPress REST API exposes the published post collection. Admin access is **not required** for the published posts currently exposed through the API. Admin/application-password access would only be needed for drafts, private posts, deleted content, restricted media, or CMS-side configuration.

The CMS source endpoints used for the migration are:

- `https://nairaleap.ct.ws/wp-json/`
- `https://nairaleap.ct.ws/wp-json/wp/v2/posts`
- `https://nairaleap.ct.ws/wp-json/wp/v2/media`
- `https://nairaleap.ct.ws/wp-json/wp/v2/categories`
- `https://nairaleap.ct.ws/wp-json/wp/v2/tags`

## Recommended next work for the next agent

1. Re-check the deployed Vercel production deployment for commit `2ee121e` and verify that Vercel has picked up the large migration commit.
2. If production deployment size or performance is a concern, move the 22 MB editorial snapshot into a database/API-backed content layer instead of bundling every post into the application JavaScript.
3. Prepare the Admin Studio with two wings: Website and Portal.
4. Design the article FAQ/discussion plugin with moderation, abuse controls, and per-article threads.
5. Design social-media distribution as a draft/approval workflow first; add provider connectors only after the target platforms and credentials are confirmed.
6. Do not move service intake back into the editorial homepage; `/services` remains the portal boundary.

## Motion polish checkpoint — 2026-10-07

### Recently completed

- Added route-aware editorial page-enter transitions using a stable TanStack Router pathname/search key.
- Added animated editorial menu entry, nested section/group reveal, active control treatment, and submenu hover/focus translation.
- Added separate homepage hero frame/media entry motion, story-card reveals, carousel-card motion, ticker surface polish, and ad-slot hover feedback.
- Extended `prefers-reduced-motion: reduce` handling to all new motion classes.

### Animation/motion decisions

- Motion is CSS-first and compositor-friendly: opacity, transform, color, border, and box-shadow only.
- The existing homepage content, route structure, ticker, 10-story limit, and carousel remain unchanged.
- Menu animation is mount-based; no exit animation is claimed because the panel is conditionally unmounted on close.
- Route transition keys serialize TanStack Router search state with `JSON.stringify` to remain SSR-safe.

### Verification

- `npx eslint src/components/layout/EditorialLayout.tsx src/routes/index.tsx` — passed.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed; bundler emitted existing third-party `use client` directive warnings only.
- `git diff --check` — passed.
- Local browser smoke check — homepage rendered, with `page-enter`, `editorial-hero-in`, `editorial-card-in`, and `editorial-menu-in` computed animations observed.

### Known limitations

- The legacy `cypress/e2e/service-navigation.cy.ts` suite still targets the old portal homepage at `/`; the current service directory is `/services`. Its 24 runtime failures are unrelated to this motion change and should be fixed by updating the suite contract separately.

## Portal blog link and grid tightening — 2026-10-07

### Recently completed

- Tightened the homepage Top Stories grid spacing while preserving the three-column desktop layout introduced by `76fc263`.
- Replaced the desktop portal header's text-only Blog item with a dedicated accessible `BookOpen` icon control, and added the same icon beside the mobile menu trigger.
- Both responsive controls link to `/`, the editorial website homepage; the mobile menu retains its text Blog item for discoverability.
- Updated the branding regression to exercise the canonical portal route at `/services` and assert the visible blog icon destination.

### Verification

- Targeted ESLint for `AppLayout.tsx`, `index.tsx`, and `brand-auth.cy.ts` — passed.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed; existing third-party `use client` directive warnings only.
- `git diff --check` — passed.
- `npx cypress run --spec cypress/e2e/brand-auth.cy.ts` — passed, 4 tests.
- Full `npm run lint` remains blocked by four pre-existing Prettier errors in unrelated type files under `src/features/*/types.ts`.

### Files changed

- `src/components/layout/AppLayout.tsx`
- `src/routes/index.tsx`
- `cypress/e2e/brand-auth.cy.ts`

## Admin customer request workspace — 2026-10-07

### Recently completed

- Merged customer onboarding requests into the Admin Studio → Service Portal → Request queue workspace.
- Added a protected server-side admin read path for `service_requests`, using the signed-in Supabase user's `app_metadata.role = 'admin'` claim.
- Added admin follow-up status controls for Submitted, In review, Resolved, and Needs attention.
- Added customer contact links, onboarding payload detail cards, search/status filters, refresh, and CSV export for the full request queue.
- Added the additive migration `supabase/migrations/20261007190000_admin_service_request_access.sql` with the matching RLS policies.

### Verification

- `npm run lint` — passed with 8 existing non-blocking warnings.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed; bundler emitted existing third-party `use client` directive warnings only.
- `git diff --check` — passed.
- `npx cypress run --spec cypress/e2e/admin-studio.cy.ts` — passed, 4 tests.

### Required deployment step

- Apply the new Supabase migration after the base service-request migration.
- Set `app_metadata.role = 'admin'` only for approved internal operators before using the queue.
- The migration has not been applied to the production Supabase project in this checkpoint.

## Protected Admin Studio and request queue controls — 2026-10-07

The Admin Studio now has a dedicated `/admin-login` entry point. `/admin` is guarded server-side by the Supabase Auth `app_metadata.role = 'admin'` claim; unauthenticated and non-admin users are redirected to the admin login. Admins can sign in once, manage both Website and Service Portal workspaces, and sign out from the Admin Studio shell. The customer `/auth` flow remains the customer entry point and redirects an authenticated admin to Admin Studio rather than the customer dashboard.

The customer request queue now supports search, status filtering, service filtering, newest/oldest ordering, customer-name A–Z/Z–A ordering, status ordering, result counts, CSV export, and follow-up status updates. The Supabase admin RLS migration from the prior checkpoint remains required in the target database, and approved admin users still need `app_metadata.role = 'admin'`.

Verification for this checkpoint: targeted ESLint, `npx tsc --noEmit`, `npm run lint`, `npm run build`, and the protected Admin Studio Cypress spec passed. The full Admin Studio workflow is only accessible in tests when a real approved admin session is available; unauthenticated access is covered by the current regression.

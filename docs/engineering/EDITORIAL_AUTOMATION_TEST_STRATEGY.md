# NairaLeap — Editorial Automation Test Strategy

**Workstream:** Autonomous Editorial Intelligence, Social Distribution & Team Workspaces.
**Status:** Phase A architecture deliverable. Defines the mandatory verification regime; autonomous modes unlock only when their test groups pass with recorded evidence.

Related: `EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md` (stage gates), `AGENT_OPERATING_POLICIES.md`, `EDITORIAL_AUTOMATION_DATA_MODEL.md`, `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`.

---

## 1. Principles

1. **Evidence, not claims.** A stage's exit criteria name the tests and the recorded outputs; "it compiled" is never evidence of correctness.
2. **Shadow-mode-first.** Ingestion and verification run in shadow mode with zero public writes; their exit criteria must pass before any pipeline item flows onward.
3. **Existing quality checks are preserved.** `npx tsc --noEmit`, `npm run lint`, `npm run build`, `git diff --check`, the Cypress suites (`admin-article-archive`, `admin-article-delete`, `admin-article-edit-published`, `admin-studio`, `editorial-homepage`, `brand-auth`, …) and the boundary audits (`audit:leapbot-boundaries`, `audit:leapbot-workflow-boundaries`, `audit:service-intake`) keep passing; new work adds to them, never around them. Pre-existing known failures (legacy `service-navigation.cy.ts`; Prettier blockers in `src/features/*/types.ts`) stay owned by their own workstreams.
4. **Permission isolation is tested negatively.** Every boundary gets tests asserting denial, not just permitted paths.
5. **Fixtures over live calls.** Agents are tested against recorded fixtures (feeds, articles, platform responses); live external calls appear only in explicitly marked integration suites with rate-limit-safe behaviour.

## 2. Test layers

| Layer              | Scope                                                                                                                                                       | Tooling basis                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| L1 Unit            | Pure logic: classification, clustering keys, slot math (Africa/Lagos), fingerprinting, redaction                                                            | `bun test` (existing audit-script pattern)                                                    |
| L2 Server-function | Zod validators + role resolvers + repository functions against D1 miniflare/local bindings                                                                  | Existing `createServerFn` patterns                                                            |
| L3 D1 integration  | Migrations apply; idempotency UNIQUE constraints; chunked-bind behaviour (≤100 params); outbox dispatch recovery                                            | `wrangler d1` local/staging                                                                   |
| L4 Worker          | Cron sweep unchanged-ness; queue consumers; emergency stop; backoff/dead-letter                                                                             | Worker integration harness on staging                                                         |
| L5 E2E             | Cypress suites for new admin sections and both workspaces                                                                                                   | Existing cypress setup                                                                        |
| L6 Boundary audit  | Scripted assertions that no code path bypasses the editorial repository, that agents hold only matrix permissions, and that secrets never reach logs/client | New `audit:editorial-automation-boundaries` script, extending the existing audit-script style |

## 3. Mandatory test groups per brief area

| Brief area                       | Mandatory tests                                                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source discovery                 | Registry enforcement (unregistered source = hard refusal); proposed-source inertness until approved                                                                                    |
| Feed ingestion                   | Fixture feeds parse; malformed items rejected; per-source crawl limits enforced; fetch history written                                                                                 |
| Duplicate detection              | Canonical-URL hash uniqueness; duplicate-of marking; published-story suppression                                                                                                       |
| Story clustering                 | Same-event fixture reports cluster together; distinct events do not; one candidate per cluster per cycle                                                                               |
| Category matching                | Only existing `editorial_categories` ids accepted; unknown ids rejected; `mergeCategories` union respected                                                                             |
| Evidence collection              | Evidence rows carry locator + quote; missing evidence fails the candidate, not silently                                                                                                |
| Independent fact validation      | Labelled fixture set (known-good/known-bad) drives decision accuracy checks; sensitive categories always route to human review; a confidence value alone never produces QUALIFIED      |
| Article generation               | Field semantics identical to `saveEditorialArticle` (limits, slug rules, category ids); preview validation gate                                                                        |
| Image-rights validation          | Unlicensed/`held_for_review` assets block publish-ready variants; licence records mandatory on every used asset                                                                        |
| Article persistence              | Writes go only through the established editorial repository path (L6 boundary audit); archived/trashed semantics preserved (publish clears archive flag; trash never silently cleared) |
| Scheduling                       | Slot computation in Africa/Lagos; publish_at future-only validation; quality-over-quota behaviour (fewer articles when fewer qualify)                                                  |
| Actual scheduled publication     | Cron sweep publishes only due, unarchived, undeleted scheduled rows; **existing cron behaviour regression-locked**                                                                     |
| Publication event delivery       | Outbox rows only on confirmed publication (scheduling alone writes none); crash between insert and dispatch recovered by sweep; event payload complete                                 |
| Social variant generation        | One variant per (event, account); copy/creative distinct per platform; only approved headline/summary/URL/rights-cleared asset used                                                    |
| Platform authentication          | Secret-only credential resolution; `AUTH_REQUIRED` transitions on 401/refresh failure; tokens never in logs (L6 redaction test)                                                        |
| Per-platform posting             | Only `DIRECT_PUBLISH_READY` accounts post; manual-handoff packages for all other states; 429 backoff; publication verification recorded or `unverifiable`                              |
| Duplicate prevention             | (event_id, account_id) UNIQUE under redelivery; replayed events produce zero second posts                                                                                              |
| Retry and dead-letter            | Bounded backoff; attempt ceiling; dead-letter surfaced in monitor; failed platform never blocks others                                                                                 |
| Team permission isolation        | Contributor/reviewer/manager/service matrices (access model §4) tested both positively and negatively per capability                                                                   |
| Service-record access boundaries | Operators see only assigned requests; notes/PII restrictions enforced server-side; Agent E's sanctioned-field-only scope; no duplicate request rows created                            |

## 4. Shadow-mode exit criteria (stages 1–3)

- Zero public writes during shadow operation (audit-verified over the full shadow window).
- Duplicate/cluster precision reviewed by an administrator against labelled samples.
- Decision-quality report for Agent B on the fixture set, retained as stage evidence.
- Draft provenance completeness: 100% of sampled drafts carry execution + source + licence references.
- Boundary audit green throughout; no limit breaches; fetch history clean.

## 5. CI integration

- New suites run alongside existing checks in CI; L6 boundary audit is a required job, not an optional script.
- Integration suites that need external credentials are staged-environment jobs only; production is never a test target (issue #16 restriction).
- Each implementation stage's PR must include: the stage's test-group results, the migration rehearsal output (staging apply + rollback), and any deviation from this strategy with justification.

## 6. Evidence retention

- Test outputs, fixture sets and decision-quality reports are committed under `qa-artifacts/` (existing directory convention) per stage, so the administrator and Manus review can audit the actual evidence behind each gate claim.
- A gate claim without retained evidence is invalid; the implementation plan's exit criteria reference this rule explicitly.

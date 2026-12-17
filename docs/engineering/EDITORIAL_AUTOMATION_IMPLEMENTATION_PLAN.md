# NairaLeap — Editorial Automation Implementation Plan

**Workstream:** Autonomous Editorial Intelligence, Social Distribution & Team Workspaces.
**Status:** Phase A architecture deliverable. Sequencing plan only — nothing here is built in Phase A, and **no stage starts until its preconditions are met**.

Related: `EDITORIAL_INTELLIGENCE_AND_DISTRIBUTION_ARCHITECTURE.md`, `EDITORIAL_AUTOMATION_DATA_MODEL.md`, `EDITORIAL_AUTOMATION_TEST_STRATEGY.md`, `AGENT_OPERATING_POLICIES.md`, `SOCIAL_PLATFORM_CAPABILITY_MATRIX.md`, `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`.

---

## 0. Preconditions (all required before stage 1)

1. **Administrator approval** of this architecture, the risk register and the implementation sequence.
2. **Completed Manus independent review** — the review package's findings section populated with evidence-backed findings; approval claimed only on that evidence.
3. **Release gate respected** — issue #16 governs any deployment; until its checklist advances, all work is local/preview/staging only. **No production deployment is authorised.**
4. Base verification on the target commit: `npx tsc --noEmit`, `npm run lint`, `npm run build` green (known pre-existing exceptions documented in `DEVELOPMENT_HANDOFF.md` remain owned by their own workstreams).

## Stage map

| Stage | Name                               | Ships                                                                            | Autonomous publishing?  | Independently shippable |
| ----- | ---------------------------------- | -------------------------------------------------------------------------------- | ----------------------- | ----------------------- |
| 0     | Foundations                        | Migrations (staging), role resolver, agent configuration tables, governance stop | No                      | Yes                     |
| 1     | Source registry + Agent A (shadow) | Scout writes candidates only; nothing public                                     | No                      | Yes                     |
| 2     | Agent B (shadow)                   | Verification decisions on candidates                                             | No                      | Yes                     |
| 3     | Agent C (shadow drafts)            | Drafts + review queue; no scheduling rights                                      | No                      | Yes                     |
| 4     | Human-gated activation             | Editorial review gate live; C may schedule; existing cron publishes              | Human-approved only     | Yes                     |
| 5     | Outbox + social (manual handoff)   | `article.published` events; D prepares handoff packages                          | No platform posting     | Yes                     |
| 6     | Team workspaces                    | Editorial Team Workspace + Services Operations Workspace                         | No                      | Yes                     |
| 7     | Social adapters (first platform)   | One evidenced platform in `DIRECT_PUBLISH_READY`                                 | Yes, that platform only | Yes                     |
| 8     | Direct publishing expansion        | Additional evidenced platforms                                                   | Per-platform only       | Yes                     |
| 9     | Full autonomous mode               | Default-autonomous pipeline with gates as policy                                 | Yes, within policies    | Yes                     |

## Stage 0 — Foundations

- D1 migrations for the satellite tables (`EDITORIAL_AUTOMATION_DATA_MODEL.md` §4) applied **staging-first**; never production before the gate opens.
- Server-side role resolver over `user_roles`; existing `requireAdmin()` untouched.
- `agent_configurations`, `agent_executions`, emergency-stop singleton; Admin Studio "Agent Operations" shell (overview + pause/resume + audit log) reusing existing navigation/design system.
- **Testing scope:** role isolation tests, stop-flag tests, migration apply/rollback rehearsal on staging.
- **Rollback:** migrations are additive; drop-scripts rehearsed; no core table touched.
- **Exit evidence:** staging migrations applied and rehearsed; governance stop verified to halt all consumers.

## Stage 1 — Source registry + Agent A (shadow mode)

- Registry UI in Agent Operations; sources seeded `proposed`; admin approval flow live.
- Agent A fetches registered sources on schedule, writes `news_candidates`, clusters, fetch history. `shadow_mode = 1`: candidates are visible only in the discovery history, nothing flows onward.
- **Testing scope:** feed ingestion, duplicate detection, clustering, category matching, source-limit enforcement, robots/ToS compliance checks (test strategy §5).
- **Rollback:** pause A; drop candidates.
- **Exit evidence:** ≥2 weeks of clean shadow operation: no limit breaches, duplicate/cluster precision reviewed by an administrator, fetch history clean.

## Stage 2 — Agent B (shadow mode)

- Verification decisions recorded on shadow candidates with evidence; REVIEW_REQUIRED routing exercised with real human reviewers in the new queue.
- **Testing scope:** evidence collection, independent fact validation on known-good and known-bad fixture candidates, sensitivity routing, no-confidence-score-as-proof audit.
- **Exit evidence:** decision quality reviewed by administrators against a labelled fixture set; human-review routing demonstrably mandatory for sensitive categories.

## Stage 3 — Agent C (shadow drafts)

- C generates drafts from QUALIFIED candidates through the established editorial repository path; articles land as drafts in the editorial review queue; provenance and asset licence records written; media starts landing in R2 with licence records.
- **Testing scope:** article generation, image-rights validation, article persistence (field semantics identical to `saveEditorialArticle`), preview validation.
- **Exit evidence:** drafts read correctly in the studio archive; provenance complete on 100% of sampled drafts; zero writes outside the repository path (boundary audit).

## Stage 4 — Human-gated activation

- Editorial review gate live: approved drafts are scheduled by an approved human role (admin, or editorial manager if administrators grant it); the **existing** cron sweep (`publishDueEditorialArticles`) remains the only publisher. C gains schedule rights only now.
- Volume target activated: ten qualified articles/day across configured slots (Africa/Lagos), quality over quota.
- **Testing scope:** scheduling → actual scheduled publication (cron) end-to-end on staging; review-gate permission tests; slots computation.
- **Exit evidence:** one full week of human-gated publication on staging with clean audit trail and zero unauthorised publishes.

## Stage 5 — Outbox + social manual handoff

- `article_published_outbox` wired into the confirmed-publication paths (cron sweep, per-article publish, bulk publish) — staging first.
- Agent D builds per-platform variants + manual-handoff packages; **no platform posting**; social publishing monitor shows handoff state.
- **Testing scope:** publication event delivery (including crash-recovery of `pending` rows), idempotency under redelivery, variant generation, duplicate prevention, dead-letter handling.
- **Exit evidence:** event integrity verified under fault injection; handoff packages correct for all matrix platforms.

## Stage 6 — Team workspaces

- Editorial Team Workspace and Services Operations Workspace per the access model; roles granted to first real users.
- **Testing scope:** team permission isolation, service-record access boundaries, revision history, submit-for-review workflow.
- **Exit evidence:** boundary audit extended and green; workspace users cannot cross surfaces (negative tests recorded).

## Stage 7 — First social platform (direct publish)

- One platform only, chosen by evidence quality in the capability matrix; app review/OAuth completed; account moved to `DIRECT_PUBLISH_READY` with recorded evidence and verification date.
- **Testing scope:** platform authentication, per-platform posting, rate-limit behaviour, publication verification, retry/dead-letter on that platform.
- **Exit evidence:** ≥1 week steady-state posting with verified results; zero fabricated confirmations; independent per-platform isolation demonstrated (failure injection on a second, non-ready account).

## Stage 8 — Direct publishing expansion

- Additional platforms only as each clears the evidence gate; per-platform enable/pause retained.
- **Exit evidence:** per-platform verification records current; capability registry re-verification window honoured.

## Stage 9 — Full autonomous mode

- Pipeline default-autonomous within policies: A→B→C→(gate rules)→publish→D, with human review exceptions per B1, quotas, emergency stop and audit in force.
- **Preconditions:** administrator sign-off on accumulated stage evidence; Manus review of the operating policies as-implemented; emergency-stop drill passed.
- **Out of scope (explicit):** payments/CRM integrations, non-English content generation, platform advertising, deleting or migrating the WordPress archive, Supabase sunset (owned by issue #16).

## Dependencies

- Stage N+1 always depends on stage N's exit evidence — no stage skipping.
- Cloudflare Queues availability on the existing plan (verify at stage 0); R2 bucket creation (stage 0/3); platform developer accounts (stages 5–8; never created without administrator approval).
- Regression work owned elsewhere (legacy cypress suite, Prettier blockers) is not a dependency of stages 0–3 but must not be broken by them; CI stays green.

## Rollback safety

- Every stage is additive (new tables, new routes, new consumers) with rehearsed drop/disable paths: pause agent → drain queues → drop staging tables → redeploy prior Worker version.
- The existing editorial and services behaviour is untouched at every stage; the Worker's `fetch`/`scheduled` semantics for current features never change (the 5-minute cron keeps its exact job).
- Production deployment of any stage happens only when issue #16's gate allows and with explicit administrator approval per deployment.

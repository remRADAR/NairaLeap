# NairaLeap — Agent Operating Policies

**Workstream:** Autonomous Editorial Intelligence, Social Distribution & Team Workspaces.
**Status:** Phase A architecture deliverable. These policies are binding on every autonomous agent once implementation begins; changes require administrator approval.

Related: `EDITORIAL_INTELLIGENCE_AND_DISTRIBUTION_ARCHITECTURE.md` (architecture), `EDITORIAL_AUTOMATION_DATA_MODEL.md` (state), `SOCIAL_PLATFORM_CAPABILITY_MATRIX.md` (platform evidence), `TEAM_WORKSPACES_AND_ACCESS_MODEL.md` (permissions), `EDITORIAL_AUTOMATION_TEST_STRATEGY.md` (verification).

---

## 1. Purpose and scope

These policies govern the autonomous agents (A–E) defined in the architecture document: what each agent may do, on what schedule, within which limits, and what it must never do. They exist so that autonomy is bounded by auditable rules rather than by prompt good intentions.

Agents:

| Agent | Name                              | Writes                                                                                         |
| ----- | --------------------------------- | ---------------------------------------------------------------------------------------------- |
| A     | News Scout & Scraper              | Source-health records, news candidates, evidence extracts, cluster records                     |
| B     | News Verification & Qualification | Verification decisions, fact-check evidence, sensitivity flags                                 |
| C     | Editorial Writing & Scheduling    | Editorial drafts/revisions via the established editorial repository, asset records, provenance |
| D     | Social Creative & Distribution    | Social content variants, platform jobs, delivery records, account connection state             |
| E     | Services Operations Assistant     | Nothing (read-only answers)                                                                    |

No agent other than the paths above may write anything. No agent writes to `service_requests` (Agent E reads only). No agent other than C touches `editorial_articles`, and C touches it only through the established editorial repository contract.

## 2. Global policies (all agents)

### G1 — Audit trail

Every agent action that creates, changes or decides anything writes an execution record: agent id, action, input reference, output/decision, timestamps (UTC stored; Africa/Lagos for display scheduling), outcome, and error class if failed. Execution records are append-only. Deletion is an administrator action with its own audit entry.

### G2 — Least privilege

Each agent has exactly the permissions its tasks require (matrix in `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`). An agent that needs a new permission requires an administrator-approved policy change, recorded here and in the audit log — never a runtime workaround.

### G3 — Schedules and cadence

- Agent A: default sweep every 30 minutes per active source, respecting each source's crawl limits; never more frequently than a source's registered minimum interval.
- Agent B: event-driven on new candidates; a re-verification sweep runs hourly for candidates awaiting corroboration that has since arrived.
- Agent C: runs after QUALIFIED decisions; publication slots are configurable, default three slots per day in Africa/Lagos time.
- Agent D: event-driven on `article.published` outbox events; per-platform rate-limit schedules come from the capability matrix.
- Agent E: on-demand only.
  All schedules are data (agent configuration), changeable by administrators without redeploy.

### G4 — Enable/pause and emergency stop

Every agent has an enable flag and a pause flag in its configuration. A global emergency stop (single flag, administrator-controlled) is checked by every consumer and cron entry point **before any external call or write**. When stopped, in-flight jobs finish their current item and halt; nothing new is picked up. The stop state and who set it are audited.

### G5 — Failure containment

- Any agent error is contained: it fails its own job, records the failure class, and never blocks another agent or another platform job.
- Retries use bounded exponential backoff with a per-job attempt ceiling; exhausted jobs enter a dead-letter state surfaced in the Agent Operations failure alerts.
- Repeated failures of the same class (threshold configurable, default 5 consecutive) auto-pause that agent and raise an alert; auto-pause is itself audited.

### G6 — Rate limits and resource ceilings

- Per-source fetch caps for A (registered crawl limits are hard limits).
- Per-agent queue depth caps and per-run item caps to bound cost.
- LLM/model usage budgets per agent per day; exceeded budgets queue work for the next window instead of failing silently.
- D1 access follows the repository conventions proven in `src/features/editorial/d1.ts`: chunked bound parameters (≤100 per statement, chunk 90), per-item statements instead of multi-statement transactions.

### G7 — Secrets and credentials

Credentials exist only as Workers secrets or secret-backed references. They never appear in: logs, execution records, client code, ordinary database rows, URLs, or error messages. Token values are redacted by a single logging helper before any record is written. OAuth tokens are stored only in the designated secret storage; refresh happens in place, never by copy.

### G8 — Data integrity

- Every write is idempotent: retried jobs must not duplicate rows (natural keys: candidate fingerprint, outbox event id, platform job id).
- Timestamps stored in ISO-8601 UTC; Africa/Lagos applied at presentation and for publication-slot computation.
- No agent ever deletes history rows.

### G9 — Human oversight

Sensitive-category and disputed-claim content always routes to human review (B2). No autonomous publishing exists until stage 4's human gate is passed (implementation plan). Even after autonomy: the editorial review queue, failure alerts and pause controls remain available at all times, and administrators can demote any agent to shadow mode instantly.

### G10 — Honesty of records

No fabricated capability, source, verification result or publication confirmation. If an agent cannot verify something, the record says so (`unknown`/`unverified`), it never guesses a value that looks verified.

## 3. Agent-specific policies

### A1 — News Scout & Scraper

- Access only registered sources, only via their registered fetch method, only within their crawl limits and usage policy.
- A newly discovered source is recorded as `proposed`; it is inert until an administrator approves it. The agent may recommend, never activate.
- Extract and store: canonical URL, publication timestamp, headline, byline if present, factual evidence snippets with locator (quote + position), topic classification against existing NairaLeap categories.
- Duplicate handling: candidates matching an already-published story (slug, canonical URL, or cluster with a published member) are marked `duplicate_of` and never submitted to verification as fresh candidates.
- Clustering: reports of the same event share a cluster id; each cluster yields at most one candidate pipeline item per verification cycle.
- Source-health records update after every fetch: success/failure, latency, robots/ToS note, last-good timestamp. A source breaching its limits or failing repeatedly is auto-suspended and flagged for administrator review.
- Prohibited: scraping behind authentication, bypassing robots exclusions or a source's stated terms, harvesting personal data, re-fetching at rates beyond the registry.

### B1 — News Verification & Qualification

- Every candidate receives a decision: `QUALIFIED | REVIEW_REQUIRED | REJECTED` — with evidence and a written explanation retained.
- Validate: factual-claim accuracy, source credibility, independent corroboration (≥2 independent sources for material claims, per source-reliability rules), names/dates/numbers/locations, attribution and quotations, duplicate coverage, Nigerian relevance, copyright and image-use status, editorial sensitivity, missing or conflicting information.
- A numerical confidence score may be recorded as metadata but is **never proof of truth**; decisions cite evidence, not scores.
- Mandatory human review by default for: sensitive categories (as configured by administrators — at minimum crisis, crime, health, elections, security), materially disputed claims, and any candidate where corroboration is incomplete.
- REJECTED decisions record the reason class; rejected material is retained for audit but never re-enters the pipeline unless an administrator reopens it.

### C1 — Editorial Writing & Scheduling

- Generate original articles only: original reporting and synthesis from verified facts, with sources identified and linked. Republishing another publisher's full article with superficial rewriting is prohibited (spinner ban).
- Select only real NairaLeap category IDs from `editorial_categories`; generate tags and SEO metadata; resolve only authorised featured images with licence records.
- Persist exclusively through the established editorial repository path with the `saveEditorialArticle` field semantics (title ≤240, excerpt ≤5,000, content ≤500,000, tags ≤50, slug rules). Never bypass editorial server functions or authorisation rules.
- Stage discipline: before the stage-4 human gate, C writes drafts and review-queue items only — never `scheduled`, never `published`. After the gate, C may schedule into configured slots; actual publication remains the existing cron sweep's job.
- Provenance: every article records the agent execution id, source article links, and asset licence references.
- Volume: target ten qualified articles/day across configurable slots (Africa/Lagos). Quality over quota: if fewer than ten qualify, publish fewer; never lower verification standards to hit the number.
- Validate previews before submission; an article that fails preview validation is returned to draft with the failure recorded.

### D1 — Social Creative & Distribution

- Trigger exclusively on a confirmed `article.published` outbox event. Scheduling must never trigger distribution.
- Use only the approved headline, summary, public URL and rights-cleared featured image; build distinct copy/creative per platform — never one blob posted everywhere.
- Respect the capability registry: an account in `NOT_CONNECTED | AUTH_REQUIRED | APP_REVIEW_PENDING | MANUAL_HANDOFF | DISABLED` is never auto-posted to. Only `DIRECT_PUBLISH_READY` accounts (with recorded evidence and verification date) are automated.
- Never claim direct publication a network does not support; never bypass app review, OAuth, developer or publishing requirements; never fabricate a posting result — verify after posting where the platform allows, and record the verified state.
- Rate limits: honour each platform's documented limits with margin; back off on 429s; independent per-platform retries; dead-letter after the attempt ceiling.
- Isolation: a failed platform never blocks other platforms and never blocks the article.

### E1 — Services Operations Assistant

- Read-only over authorised services-portal data through sanctioned server functions.
- May answer questions about request status, catalogue information, and assignment state for the authorised service team member asking.
- Must not access editorial records, admin capabilities, other users' requests, or any write path — not because of a UI absence, but because its permission set excludes them server-side.
- If the services team does not confirm its usefulness during evaluation, it is dropped without residue.

## 4. Change management

- Any change to this document requires administrator approval and an audit entry referencing the approved version.
- Agents read the policy version recorded in their configuration; a policy change takes effect on the next job pickup, never mid-job.
- The Manus review must scrutinise these policies (agent separation, limits, human gates) as part of the Phase A review.

# NairaLeap — Editorial Automation Data Model (Migration Proposal)

**Workstream:** Autonomous Editorial Intelligence, Social Distribution & Team Workspaces.
**Status:** Phase A architecture deliverable. A proposal only — no migration is authored or applied in Phase A; implementation migrations run staging-first and never against production before the issue #16 release gate opens.

Related: `EDITORIAL_INTELLIGENCE_AND_DISTRIBUTION_ARCHITECTURE.md` §3/§6, `TEAM_WORKSPACES_AND_ACCESS_MODEL.md`, `AGENT_OPERATING_POLICIES.md`, `EDITORIAL_AUTOMATION_IMPLEMENTATION_PLAN.md`.

---

## 1. Reuse first: what already exists and is reused unchanged

Verified against `cloudflare/migrations/0001–0006` and the repository modules. **No core table is altered** by this proposal; every new structure is additive.

| Existing object                                                                                                                            | Owner                                          | Reuse in this workstream                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editorial_articles` (slug UNIQUE; status draft/scheduled/published; publish_at; archived_at/deleted_at; category_ids/category_paths JSON) | Editorial CMS (`src/features/editorial/d1.ts`) | The one article store. Agent C writes through the established repository path; the outbox reads lifecycle transitions; nothing else touches it                  |
| `editorial_categories` (id PK, path JSON, source wordpress/studio)                                                                         | Editorial CMS                                  | Category classification target for Agent A/B/C (`mergeCategories` union is the canonical category list)                                                         |
| `editorial_article_views`                                                                                                                  | Editorial CMS                                  | Unchanged; reader analytics stay admin-only                                                                                                                     |
| `editorial_settings`, `editorial_ads`                                                                                                      | Editorial CMS                                  | Unchanged                                                                                                                                                       |
| `service_requests` (id, user_id, service_id, schema_version, status, submitted_payload, `UNIQUE(user_id, idempotency_key)`, source)        | Services portal (`src/lib/nairaleap-d1.ts`)    | The one service-request store. Services Operations Workspace reads/updates it; Agent E reads a sanctioned field subset. No duplicate customer or request tables |
| `user_roles` (proposed in access model §3)                                                                                                 | Access model                                   | Role source for humans and agent identities                                                                                                                     |

Repository conventions that new code must follow (verified in d1.ts): single `ARTICLE_COLUMNS`-style projections; lifecycle predicates kept in step with `getStudioArticleLifecycle`; chunked bind parameters (≤100, chunk 90); per-item statements with reported results instead of multi-statement transactions; ISO-8601 UTC text timestamps.

## 2. Conventions for new tables

- Prefix `editorial_automation_` for subsystem-owned tables (keeps the existing namespaces clean).
- Primary keys: text ids (existing pattern) or `(natural key)` UNIQUE constraints for idempotency.
- Timestamps: TEXT ISO-8601 UTC (existing pattern); scheduling math uses Africa/Lagos at the application layer.
- Every table carries `created_at`; mutable rows carry `updated_at`.
- JSON-in-TEXT columns only where the existing schema already does so (tags, category paths, payloads); structured columns otherwise.
- Indexes named `<table>_<cols>_idx` (existing pattern).

## 3. Entity map (brief area → table)

| Brief area                                 | Table(s)                                                                         | Notes                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| Source registry                            | `news_sources`                                                                   | Administrator-controlled registry                  |
| Source fetch history                       | `source_fetch_history`                                                           | One row per fetch attempt                          |
| News candidates                            | `news_candidates`                                                                | Pipeline items submitted to verification           |
| Story clusters                             | `story_clusters` (+ `news_candidates.cluster_id`)                                | Event grouping                                     |
| Evidence and fact checks                   | `verification_evidence`, `verification_decisions`                                | Agent B outputs                                    |
| Editorial drafts and revisions             | Reuse `editorial_articles` + `editorial_revisions`                               | Revisions are new; the article row stays canonical |
| Article-source relationships               | `article_source_links`                                                           | Provenance and attribution                         |
| Asset and licence records                  | `media_assets`, `asset_licence_records`                                          | R2-backed; replaces growing inline images          |
| Publication schedule                       | `publication_slots` (+ existing `publish_at`)                                    | Configurable slots, Africa/Lagos                   |
| Social accounts                            | `social_accounts`                                                                | Capability registry rows                           |
| Social content variants                    | `social_content_variants`                                                        | Per-platform creative                              |
| Social publishing jobs                     | `social_publish_jobs`                                                            | Per-platform, idempotent                           |
| Agent configurations and execution records | `agent_configurations`, `agent_executions`                                       | Schedules, flags, audit                            |
| Editorial reviews and approvals            | `editorial_reviews`                                                              | Workspace review workflow                          |
| Publication event outbox                   | `article_published_outbox`                                                       | §6 of architecture                                 |
| Team assignments and service operations    | `service_team_assignments`, `service_request_notes` (+ reuse `service_requests`) | Additive satellite tables; request rows untouched  |

## 4. DDL sketches (proposal — not migrations)

### 4.1 Source registry and discovery

```sql
CREATE TABLE IF NOT EXISTS news_sources (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  origin_url TEXT NOT NULL,
  fetch_method TEXT NOT NULL CHECK (fetch_method IN ('rss','atom','sitemap','api','html')),
  state TEXT NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed','active','suspended','retired')),
  topic_classification TEXT NOT NULL,          -- NairaLeap category ids (JSON array)
  reliability TEXT NOT NULL CHECK (reliability IN ('primary','established','unproven','poor')),
  usage_policy TEXT NOT NULL,                  -- robots/ToS notes + permitted extraction
  crawl_limit_per_hour INTEGER NOT NULL DEFAULT 4,
  min_fetch_interval_minutes INTEGER NOT NULL DEFAULT 30,
  fetch_config TEXT NOT NULL DEFAULT '{}',     -- per-method settings (JSON text)
  recommended_by_agent INTEGER NOT NULL DEFAULT 0,
  approved_by TEXT,                            -- admin user id; NULL while proposed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_fetch_history (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES news_sources(id),
  fetched_at TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','not_modified','error','rate_limited','skipped')),
  http_status INTEGER,
  latency_ms INTEGER,
  items_found INTEGER NOT NULL DEFAULT 0,
  error_class TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS source_fetch_history_source_idx ON source_fetch_history (source_id, fetched_at DESC);

CREATE TABLE IF NOT EXISTS story_clusters (
  id TEXT PRIMARY KEY NOT NULL,
  event_fingerprint TEXT NOT NULL UNIQUE,      -- canonical event identity (title/date/entities hash)
  first_seen_at TEXT NOT NULL,
  member_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','published','closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS news_candidates (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES news_sources(id),
  cluster_id TEXT REFERENCES story_clusters(id),
  canonical_url TEXT NOT NULL,
  canonical_url_hash TEXT NOT NULL UNIQUE,     -- idempotency: same URL never re-enters
  title TEXT NOT NULL,
  published_at TEXT,                           -- source-declared publication timestamp
  evidence TEXT NOT NULL DEFAULT '[]',         -- factual evidence snippets + locators (JSON)
  category_id INTEGER,                         -- must exist in editorial_categories
  duplicate_of TEXT REFERENCES news_candidates(id),
  state TEXT NOT NULL DEFAULT 'discovered'
    CHECK (state IN ('discovered','submitted','verified','review_required','rejected','consumed')),
  discovered_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS news_candidates_state_idx ON news_candidates (state, discovered_at DESC);
```

### 4.2 Verification

```sql
CREATE TABLE IF NOT EXISTS verification_decisions (
  id TEXT PRIMARY KEY NOT NULL,
  candidate_id TEXT NOT NULL UNIQUE REFERENCES news_candidates(id),
  decision TEXT NOT NULL CHECK (decision IN ('QUALIFIED','REVIEW_REQUIRED','REJECTED')),
  reason_class TEXT,                            -- e.g. 'insufficient_corroboration'
  explanation TEXT NOT NULL,                    -- written explanation, not a score
  confidence_value REAL,                        -- metadata only; NEVER proof of truth (B1)
  requires_human_review INTEGER NOT NULL DEFAULT 0,
  reviewed_by TEXT,                             -- human reviewer when reviewed
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verification_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  decision_id TEXT NOT NULL REFERENCES verification_decisions(id),
  check_kind TEXT NOT NULL,                    -- claims|sources|corroboration|entities|attribution|
                                               -- duplicates|relevance|rights|sensitivity|gaps
  finding TEXT NOT NULL,
  evidence_ref TEXT,                           -- quote/locator/URL
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS verification_evidence_decision_idx ON verification_evidence (decision_id);
```

### 4.3 Drafts, provenance, assets, scheduling

```sql
CREATE TABLE IF NOT EXISTS editorial_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  article_slug TEXT NOT NULL,                  -- joins editorial_articles(slug); no FK to keep core decoupled
  revision_number INTEGER NOT NULL,
  author_kind TEXT NOT NULL CHECK (author_kind IN ('agent','contributor','reviewer','admin')),
  author_id TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,                       -- snapshot (JSON) of the edited fields
  created_at TEXT NOT NULL,
  UNIQUE (article_slug, revision_number)
);

CREATE TABLE IF NOT EXISTS article_source_links (
  id TEXT PRIMARY KEY NOT NULL,
  article_slug TEXT NOT NULL,
  candidate_id TEXT REFERENCES news_candidates(id),
  source_url TEXT NOT NULL,
  source_name TEXT NOT NULL,
  relationship TEXT NOT NULL CHECK (relationship IN ('reported_by','corroborated_by','data_source')),
  created_at TEXT NOT NULL,
  UNIQUE (article_slug, source_url)
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,            -- R2 object key
  kind TEXT NOT NULL CHECK (kind IN ('featured','social','editorial_inline')),
  width INTEGER, height INTEGER, bytes INTEGER, mime_type TEXT,
  alt_text TEXT NOT NULL DEFAULT '',
  rights_state TEXT NOT NULL DEFAULT 'unverified'
    CHECK (rights_state IN ('owned','licensed','fair_use_asserted','unverified','held_for_review','rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS asset_licence_records (
  id TEXT PRIMARY KEY NOT NULL,
  asset_id TEXT NOT NULL UNIQUE REFERENCES media_assets(id),
  licence_kind TEXT NOT NULL,                  -- e.g. 'cc_by','vendor_licence','owned_production'
  licence_ref TEXT NOT NULL,                   -- URL/document reference
  attribution TEXT NOT NULL DEFAULT '',
  valid_until TEXT,
  verified_by TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS publication_slots (
  id TEXT PRIMARY KEY NOT NULL,
  slot_time_lagos TEXT NOT NULL,               -- HH:MM Africa/Lagos
  enabled INTEGER NOT NULL DEFAULT 1,
  max_articles INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (slot_time_lagos)
);
```

### 4.4 Publication outbox and social distribution

```sql
CREATE TABLE IF NOT EXISTS article_published_outbox (
  event_id TEXT PRIMARY KEY NOT NULL,          -- derived from (slug, revision): idempotency key
  article_slug TEXT NOT NULL,
  revision INTEGER NOT NULL,
  public_url TEXT NOT NULL,
  published_at TEXT NOT NULL,                  -- confirmed publication, never scheduling
  asset_refs TEXT NOT NULL DEFAULT '[]',       -- [{asset_id, licence_record_id}] (JSON)
  dispatched_at TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','dispatched','failed')),
  created_at TEXT NOT NULL,
  UNIQUE (article_slug, revision)
);

CREATE TABLE IF NOT EXISTS social_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  platform TEXT NOT NULL,
  account_label TEXT NOT NULL,
  connection_state TEXT NOT NULL DEFAULT 'NOT_CONNECTED'
    CHECK (connection_state IN ('NOT_CONNECTED','CONNECTED','AUTH_REQUIRED','APP_REVIEW_PENDING',
                                'DIRECT_PUBLISH_READY','MANUAL_HANDOFF','DISABLED')),
  capability_evidence_ref TEXT,                -- official documentation reference
  capability_verified_at TEXT,
  rate_limit_profile TEXT NOT NULL DEFAULT 'conservative_default',
  secret_ref TEXT,                             -- Workers secret id; NEVER a token value
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (platform, account_label)
);

CREATE TABLE IF NOT EXISTS social_content_variants (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL REFERENCES article_published_outbox(event_id),
  account_id TEXT NOT NULL REFERENCES social_accounts(id),
  copy TEXT NOT NULL,
  creative_asset_id TEXT REFERENCES media_assets(id),
  prepared_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (event_id, account_id)               -- one variant per platform per event
);

CREATE TABLE IF NOT EXISTS social_publish_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL REFERENCES article_published_outbox(event_id),
  account_id TEXT NOT NULL REFERENCES social_accounts(id),
  variant_id TEXT NOT NULL REFERENCES social_content_variants(id),
  state TEXT NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','in_progress','posted','verified','manual_handoff','failed','dead_letter','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT,
  next_retry_at TEXT,
  platform_content_id TEXT,                    -- platform's returned id, when provided
  verification_state TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_state IN ('unverified','verified','unverifiable')),
  result_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (event_id, account_id)               -- idempotency: never double-post an event to an account
);
CREATE INDEX IF NOT EXISTS social_publish_jobs_state_idx ON social_publish_jobs (state, next_retry_at);
```

### 4.5 Agent governance

```sql
CREATE TABLE IF NOT EXISTS agent_configurations (
  agent_id TEXT PRIMARY KEY NOT NULL,          -- 'A_scout','B_verify','C_writer','D_social','E_services'
  enabled INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0,
  schedule_cron TEXT NOT NULL,
  shadow_mode INTEGER NOT NULL DEFAULT 1,
  rate_profile TEXT NOT NULL DEFAULT '{}',     -- per-agent quotas/limits (JSON)
  policy_version TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_executions (
  id TEXT PRIMARY KEY NOT NULL,
  agent_id TEXT NOT NULL,
  action TEXT NOT NULL,
  input_ref TEXT NOT NULL DEFAULT '',          -- row id(s) the action acted on
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','error','skipped','paused')),
  error_class TEXT,
  detail TEXT NOT NULL DEFAULT '{}',           -- structured detail; secrets redacted (G7)
  started_at TEXT NOT NULL,
  finished_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_executions_agent_idx ON agent_executions (agent_id, started_at DESC);

CREATE TABLE IF NOT EXISTS governance_emergency_stop (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = 'global'),
  active INTEGER NOT NULL DEFAULT 0,
  set_by TEXT,
  set_at TEXT,
  reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS editorial_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  article_slug TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','changes_requested','rejected')),
  feedback TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_team_assignments (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL,                    -- joins service_requests(id); request row never altered
  assignee_id TEXT NOT NULL,
  team TEXT NOT NULL DEFAULT 'services',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','done','escalated')),
  assigned_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (request_id, assignee_id)
);

CREATE TABLE IF NOT EXISTS service_request_notes (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  note TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'team' CHECK (visibility IN ('team','admin_only')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS service_request_notes_request_idx ON service_request_notes (request_id, created_at DESC);
```

## 5. Integrity rules

1. **Idempotency everywhere.** `news_candidates.canonical_url_hash` UNIQUE; `article_published_outbox (article_slug, revision)` UNIQUE and `event_id` derived from it; `social_publish_jobs (event_id, account_id)` UNIQUE; service requests keep `UNIQUE (user_id, idempotency_key)`. Retried jobs upsert, never blind-insert.
2. **Outbox truth.** An outbox row exists only after a confirmed `status='published'` transition (cron sweep, admin publish, or bulk publish path). Scheduling writes nothing. Dispatch is marked `dispatched` only after the queue accept succeeds; a crash between insert and dispatch is recovered by a dispatcher sweep of `pending` rows.
3. **No core-table writes from satellites.** Nothing in this proposal alters `editorial_articles` or `service_requests` shape; satellites join by `slug`/`request_id`.
4. **Category integrity.** `news_candidates.category_id` must exist in `editorial_categories`; Agent C selects only from `mergeCategories` output.
5. **Rights integrity.** `media_assets.rights_state <> 'licensed'/'owned'` assets cannot be referenced by publish-ready variants; `held_for_review` blocks automation until an administrator resolves the licence record.
6. **Capability integrity.** A `social_publish_jobs` row may be created only for accounts in `DIRECT_PUBLISH_READY`; anything else produces a `manual_handoff` package, not a job.
7. **Audit integrity.** `agent_executions` is append-only; the emergency-stop row is a singleton (`id='global'`) checked before any consumer action.
8. **Consistency with existing lifecycle.** Any new state that mirrors article lifecycle derives from the row (`getStudioArticleLifecycle` precedence: trashed > archived > published > scheduled > draft) at read time; no duplicated lifecycle flags in satellites.

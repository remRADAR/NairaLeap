-- Editorial Intelligence foundation (Phase B of the Editorial Intelligence programme).
-- Additive source registry, discovery, verification, provenance, licensing, and publication
-- event structures. The existing Admin Studio and editorial repository (editorial_articles,
-- src/features/editorial/d1.ts) remain the only article store; nothing here replaces them.
-- No autonomous fetch, publishing, or distribution consumer is created by this migration.
--
-- The number 0009 is deliberately reserved after the Phase B governance migrations
-- (0007_agent_operations_foundations, 0008_agent_operations_governance_hardening) so both
-- workstreams merge without filename collisions. This migration has no dependency on them.

-- Administrator-controlled source registry. A source only becomes usable for discovery after
-- an administrator approves it; agent-suggested rows stay 'proposed' until then. Usage policy
-- notes record robots/ToS permission before any fetching is ever configured.
CREATE TABLE IF NOT EXISTS news_sources (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  origin_url TEXT NOT NULL,
  fetch_method TEXT NOT NULL CHECK (fetch_method IN ('rss', 'atom', 'sitemap', 'api', 'html')),
  state TEXT NOT NULL DEFAULT 'proposed'
    CHECK (state IN ('proposed', 'active', 'suspended', 'retired')),
  topic_classification TEXT NOT NULL DEFAULT '[]',
  reliability TEXT NOT NULL CHECK (reliability IN ('primary', 'established', 'unproven', 'poor')),
  usage_policy TEXT NOT NULL,
  crawl_limit_per_hour INTEGER NOT NULL DEFAULT 4 CHECK (crawl_limit_per_hour >= 0),
  min_fetch_interval_minutes INTEGER NOT NULL DEFAULT 30 CHECK (min_fetch_interval_minutes >= 0),
  fetch_config TEXT NOT NULL DEFAULT '{}',
  recommended_by_agent INTEGER NOT NULL DEFAULT 0 CHECK (recommended_by_agent IN (0, 1)),
  approved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (state != 'active' OR (approved_by IS NOT NULL AND usage_policy != ''))
);

-- One row per fetch attempt against a source. Written only when a separately approved
-- consumer exists; the registry and history structures are provisioned now so that any
-- future consumer is born auditable.
CREATE TABLE IF NOT EXISTS source_fetch_history (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES news_sources(id),
  fetched_at TEXT NOT NULL,
  outcome TEXT NOT NULL
    CHECK (outcome IN ('ok', 'not_modified', 'error', 'rate_limited', 'skipped')),
  http_status INTEGER,
  latency_ms INTEGER,
  items_found INTEGER NOT NULL DEFAULT 0 CHECK (items_found >= 0),
  error_class TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS source_fetch_history_source_idx
  ON source_fetch_history (source_id, fetched_at DESC);

-- Event grouping for duplicate-resistant discovery.
CREATE TABLE IF NOT EXISTS story_clusters (
  id TEXT PRIMARY KEY NOT NULL,
  event_fingerprint TEXT NOT NULL UNIQUE,
  first_seen_at TEXT NOT NULL,
  member_count INTEGER NOT NULL DEFAULT 0 CHECK (member_count >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'published', 'closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Discovery records. The canonical_url_hash unique constraint is the safe deduplication
-- guarantee: the same URL can never re-enter the pipeline, regardless of which source or
-- fetch produced it. No fetching happens by creating these rows.
CREATE TABLE IF NOT EXISTS news_candidates (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES news_sources(id),
  cluster_id TEXT REFERENCES story_clusters(id),
  canonical_url TEXT NOT NULL,
  canonical_url_hash TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  published_at TEXT,
  evidence TEXT NOT NULL DEFAULT '[]',
  category_id INTEGER REFERENCES editorial_categories(id),
  duplicate_of TEXT REFERENCES news_candidates(id),
  state TEXT NOT NULL DEFAULT 'discovered'
    CHECK (state IN ('discovered', 'submitted', 'verified', 'review_required', 'rejected',
                     'consumed')),
  discovered_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS news_candidates_state_idx ON news_candidates (state, discovered_at DESC);

-- Verification and review states (Agent B outputs, human review preserved).
CREATE TABLE IF NOT EXISTS verification_decisions (
  id TEXT PRIMARY KEY NOT NULL,
  candidate_id TEXT NOT NULL UNIQUE REFERENCES news_candidates(id),
  decision TEXT NOT NULL CHECK (decision IN ('QUALIFIED', 'REVIEW_REQUIRED', 'REJECTED')),
  reason_class TEXT,
  explanation TEXT NOT NULL,
  confidence_value REAL CHECK (confidence_value IS NULL OR
                               (confidence_value >= 0 AND confidence_value <= 1)),
  requires_human_review INTEGER NOT NULL DEFAULT 0 CHECK (requires_human_review IN (0, 1)),
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verification_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  decision_id TEXT NOT NULL REFERENCES verification_decisions(id),
  check_kind TEXT NOT NULL CHECK (check_kind IN
    ('claims', 'sources', 'corroboration', 'entities', 'attribution', 'duplicates', 'relevance',
     'rights', 'sensitivity', 'gaps')),
  finding TEXT NOT NULL,
  evidence_ref TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS verification_evidence_decision_idx
  ON verification_evidence (decision_id);

-- Draft/review lifecycle integration: revision snapshots for articles written through the
-- existing editorial repository. The article row in editorial_articles stays canonical;
-- this table never becomes a second CMS.
CREATE TABLE IF NOT EXISTS editorial_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  article_slug TEXT NOT NULL,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('agent', 'contributor', 'reviewer', 'admin')),
  author_id TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (article_slug, revision_number)
);

-- Source attribution and provenance for published work.
CREATE TABLE IF NOT EXISTS article_source_links (
  id TEXT PRIMARY KEY NOT NULL,
  article_slug TEXT NOT NULL,
  candidate_id TEXT REFERENCES news_candidates(id),
  source_url TEXT NOT NULL,
  source_name TEXT NOT NULL,
  relationship TEXT NOT NULL
    CHECK (relationship IN ('reported_by', 'corroborated_by', 'data_source')),
  created_at TEXT NOT NULL,
  UNIQUE (article_slug, source_url)
);
CREATE INDEX IF NOT EXISTS article_source_links_slug_idx
  ON article_source_links (article_slug, created_at DESC);

-- Image rights and licensing metadata. An asset with rights_state 'unverified' or
-- 'held_for_review' must never be published; enforcement belongs to the publication path.
CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('featured', 'social', 'editorial_inline')),
  width INTEGER, height INTEGER, bytes INTEGER, mime_type TEXT,
  alt_text TEXT NOT NULL DEFAULT '',
  rights_state TEXT NOT NULL DEFAULT 'unverified'
    CHECK (rights_state IN ('owned', 'licensed', 'fair_use_asserted', 'unverified',
                            'held_for_review', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS asset_licence_records (
  id TEXT PRIMARY KEY NOT NULL,
  asset_id TEXT NOT NULL UNIQUE REFERENCES media_assets(id),
  licence_kind TEXT NOT NULL,
  licence_ref TEXT NOT NULL,
  attribution TEXT NOT NULL DEFAULT '',
  valid_until TEXT,
  verified_by TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Publication event outbox (structure only). See
-- docs/engineering/EDITORIAL_PUBLICATION_EVENT_DESIGN.md for the emission contract covering
-- every existing publication path. No consumer or emitter is activated by this migration.
CREATE TABLE IF NOT EXISTS article_published_outbox (
  event_id TEXT PRIMARY KEY NOT NULL,
  article_slug TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  public_url TEXT NOT NULL,
  published_at TEXT NOT NULL,
  asset_refs TEXT NOT NULL DEFAULT '[]',
  dispatched_at TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'dispatched', 'failed')),
  created_at TEXT NOT NULL,
  UNIQUE (article_slug, revision)
);
CREATE INDEX IF NOT EXISTS article_published_outbox_state_idx
  ON article_published_outbox (state, created_at DESC);

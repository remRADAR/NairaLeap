-- Anonymous site traffic for the Admin Studio overview dashboard.
--
-- Privacy: no IP addresses, user agents, referrers, countries or any other request metadata are
-- stored. The visitor column holds a SHA-256 digest of the request's coarse client fingerprint
-- salted with the calendar day, so the value only ever identifies "this visitor, on this day" and
-- can never be used to track anyone across days. A deployment can strengthen the salt with the
-- NAIRALEAP_TRAFFIC_SALT environment variable.
--
-- Additive only: every table is created with IF NOT EXISTS and no existing table is altered.
-- Numbered 0011 to stay clear of migrations 0007-0009 used by the open draft PRs
-- #29 (mistral/phase-b-governance-hardening) and #30 (mistral/editorial-intelligence-foundation).

-- One row per (day, path) with a running view counter.
CREATE TABLE IF NOT EXISTS editorial_visit_views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
CREATE INDEX IF NOT EXISTS editorial_visit_views_day_idx ON editorial_visit_views (day);

-- One row per (day, daily-rotating anonymous visitor), the unique-visitor ledger.
CREATE TABLE IF NOT EXISTS editorial_visit_uniques (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  PRIMARY KEY (day, visitor)
);
CREATE INDEX IF NOT EXISTS editorial_visit_uniques_day_idx ON editorial_visit_uniques (day);

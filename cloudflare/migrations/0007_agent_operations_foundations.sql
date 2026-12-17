-- Phase B foundations: agent governance and execution evidence.
-- Additive only: existing editorial and service tables are untouched.

CREATE TABLE IF NOT EXISTS agent_configurations (
  agent_id TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
  schedule_cron TEXT NOT NULL,
  shadow_mode INTEGER NOT NULL DEFAULT 1 CHECK (shadow_mode IN (0, 1)),
  rate_profile TEXT NOT NULL DEFAULT '{}',
  policy_version TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_executions (
  id TEXT PRIMARY KEY NOT NULL,
  agent_id TEXT NOT NULL,
  action TEXT NOT NULL,
  input_ref TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'error', 'skipped', 'paused')),
  error_class TEXT,
  detail TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  finished_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS agent_executions_agent_idx
  ON agent_executions (agent_id, started_at DESC);
CREATE INDEX IF NOT EXISTS agent_executions_outcome_idx
  ON agent_executions (outcome, created_at DESC);

CREATE TABLE IF NOT EXISTS governance_emergency_stop (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = 'global'),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  set_by TEXT,
  set_at TEXT,
  reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS agent_audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS agent_audit_log_subject_idx
  ON agent_audit_log (subject_type, subject_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_audit_log_created_idx
  ON agent_audit_log (created_at DESC);

INSERT OR IGNORE INTO governance_emergency_stop (id, active, reason)
VALUES ('global', 0, '');

INSERT OR IGNORE INTO agent_configurations
  (agent_id, enabled, paused, schedule_cron, shadow_mode, rate_profile, policy_version, updated_at)
VALUES
  ('A_scout', 0, 0, '*/30 * * * *', 1, '{"maxItemsPerRun":50}', 'phase-b-v1', datetime('now')),
  ('B_verify', 0, 0, '@event', 1, '{"maxItemsPerRun":50}', 'phase-b-v1', datetime('now')),
  ('C_writer', 0, 0, '@event', 1, '{"maxItemsPerRun":20}', 'phase-b-v1', datetime('now')),
  ('D_social', 0, 0, '@event', 1, '{"maxItemsPerRun":20}', 'phase-b-v1', datetime('now')),
  ('E_services', 0, 0, '@on-demand', 1, '{"maxItemsPerRun":20}', 'phase-b-v1', datetime('now'));

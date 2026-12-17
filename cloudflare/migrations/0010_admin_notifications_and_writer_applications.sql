-- Admin notification centre + Call for Writers persistence.
-- Additive only: every table is created with IF NOT EXISTS and no existing table is altered.
-- Numbered 0010 to stay clear of migrations 0007-0009 used by the open draft PRs
-- #29 (mistral/phase-b-governance-hardening) and #30 (mistral/editorial-intelligence-foundation).

-- One row per successfully persisted website submission. Notifications are only ever written
-- from server-side persistence paths, never from a frontend form click. dedupe_key is unique so
-- a retried insert (or a replayed persistence path) can never create a duplicate notification.
CREATE TABLE IF NOT EXISTS admin_notifications (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL CHECK (
    source IN ('writer_application', 'service_request', 'customer_enquiry', 'other')
  ),
  submission_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_notifications_dedupe_idx
  ON admin_notifications (dedupe_key);
CREATE INDEX IF NOT EXISTS admin_notifications_created_at_idx
  ON admin_notifications (created_at DESC);

-- Call for Writers applications. Identity document fields are stored here and are only ever
-- returned to authenticated administrators through the single-application detail endpoint;
-- list endpoints and notifications never include them.
CREATE TABLE IF NOT EXISTS writer_applications (
  id TEXT PRIMARY KEY NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  location TEXT NOT NULL,
  id_type TEXT NOT NULL,
  id_number TEXT NOT NULL,
  expertise TEXT NOT NULL,
  portfolio TEXT NOT NULL DEFAULT '',
  pitch TEXT NOT NULL,
  consent INTEGER NOT NULL CHECK (consent IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'new' CHECK (
    status IN ('new', 'under_review', 'shortlisted', 'accepted', 'rejected', 'archived')
  ),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS writer_applications_idempotency_idx
  ON writer_applications (idempotency_key);
CREATE INDEX IF NOT EXISTS writer_applications_status_created_idx
  ON writer_applications (status, created_at DESC);

-- Append-only audit trail for application review actions (status changes, notes).
CREATE TABLE IF NOT EXISTS writer_application_events (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  actor TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS writer_application_events_application_idx
  ON writer_application_events (application_id, created_at);

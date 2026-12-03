-- Bulk actions for the admin article archive.
-- `archived_at` hides a story from every listing while keeping it readable by direct URL.
-- `deleted_at` is a soft delete so a bulk delete can be undone from the same archive.
-- Both are nullable timestamps rather than booleans so the archive can show when it happened.
ALTER TABLE editorial_articles ADD COLUMN archived_at TEXT;
ALTER TABLE editorial_articles ADD COLUMN deleted_at TEXT;

CREATE INDEX IF NOT EXISTS editorial_articles_archive_idx
  ON editorial_articles (deleted_at, archived_at, status);

-- Author facet for the archive's bulk filters.
CREATE INDEX IF NOT EXISTS editorial_articles_author_idx
  ON editorial_articles (author);

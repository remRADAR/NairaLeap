-- Reader view counts for published editorial articles. Counts live in their own table keyed
-- by slug so imported WordPress stories and admin-authored studio articles are both counted.
CREATE TABLE IF NOT EXISTS editorial_article_views (
  slug TEXT PRIMARY KEY NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS editorial_article_views_views_idx
  ON editorial_article_views (views DESC);

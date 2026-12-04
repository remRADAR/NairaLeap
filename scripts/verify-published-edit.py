#!/usr/bin/env python3
"""
End-to-end verification of the admin studio edit path for PREVIOUSLY PUBLISHED
articles, including imported/legacy ones.

This replays the exact SQL the app issues (upsertEditorialArticle,
findEditorialArticleOverride, listExistingEditorialSlugs, readStudioArchivePage)
against a real SQLite database built from the repo's own migrations, so the
schema, the CHECK constraints and the ON CONFLICT clause are all the real ones.

It does NOT exercise the HTTP layer or requireAdmin - those need a live admin
session. What it proves is that the persistence path accepts and keeps an edit
to an already-published article, and that a legacy article becomes a managed
override on first save.
"""
import json
import os
import sqlite3
import sys
import tempfile

MIGRATIONS = [
    "0001_service_requests.sql",
    "0002_editorial_studio.sql",
    "0003_editorial_article_lifecycle.sql",
    "0004_editorial_article_multi_categories.sql",
    "0005_editorial_article_views.sql",
    "0006_editorial_archive_bulk_actions.sql",
]

ARTICLE_COLUMNS = (
    "id, slug, title, date_label, category, category_id, category_path, "
    "category_ids, category_paths, tags, excerpt, content, source_url, image, author, status, "
    "publish_at, created_at, updated_at, archived_at, deleted_at"
)

UPSERT = f"""
insert into editorial_articles
  (id, slug, title, date_label, category, category_id, category_path, category_ids, category_paths, tags,
   excerpt, content, source_url, image, author, status, publish_at, created_at, updated_at,
   archived_at, deleted_at)
 values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19,
         ?20, ?21)
 on conflict(slug) do update set
   title = excluded.title, date_label = excluded.date_label, category = excluded.category,
   category_id = excluded.category_id, category_path = excluded.category_path,
   category_ids = excluded.category_ids, category_paths = excluded.category_paths,
   tags = excluded.tags, excerpt = excluded.excerpt, content = excluded.content,
   source_url = excluded.source_url, image = excluded.image, author = excluded.author,
   status = excluded.status, publish_at = excluded.publish_at,
   updated_at = excluded.updated_at,
   archived_at = case
     when excluded.status = 'published' then null
     else coalesce(excluded.archived_at, editorial_articles.archived_at)
   end,
   deleted_at = coalesce(excluded.deleted_at, editorial_articles.deleted_at)
"""

failures = []
checks = 0


def check(label, condition, detail=""):
    global checks
    checks += 1
    if condition:
        print(f"  PASS  {label}")
    else:
        print(f"  FAIL  {label}  {detail}")
        failures.append(label)


def build_db():
    path = os.path.join(tempfile.mkdtemp(), "verify.sqlite")
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    for name in MIGRATIONS:
        full = os.path.join("cloudflare", "migrations", name)
        with open(full, "r", encoding="utf-8") as handle:
            conn.executescript(handle.read())
    conn.commit()
    return conn


def upsert(conn, article):
    conn.execute(
        UPSERT,
        (
            article["id"],
            article["slug"],
            article["title"],
            article["date"],
            article["category"],
            article["categoryId"],
            json.dumps(article["categoryPath"]),
            json.dumps(article.get("categoryIds") or [article["categoryId"]]),
            json.dumps(article.get("categoryPaths") or [article["categoryPath"]]),
            json.dumps(article["tags"]),
            article["excerpt"],
            article["content"],
            article["sourceUrl"],
            article.get("image"),
            article["author"],
            article["status"],
            article.get("publishAt"),
            article.get("createdAt") or article["updatedAt"],
            article["updatedAt"],
            article.get("archivedAt"),
            article.get("deletedAt"),
        ),
    )
    conn.commit()


def find_override(conn, slug):
    row = conn.execute(
        f"select {ARTICLE_COLUMNS} from editorial_articles "
        "where slug = ?1 and deleted_at is null limit 1",
        (slug,),
    ).fetchone()
    return dict(row) if row else None


def existing_slugs(conn, slugs):
    if not slugs:
        return set()
    marks = ", ".join(f"?{i + 1}" for i in range(len(slugs)))
    rows = conn.execute(
        f"select slug from editorial_articles where slug in ({marks})", tuple(slugs)
    ).fetchall()
    return {r["slug"] for r in rows}


def make_article(**over):
    base = {
        "id": 1700000000000,
        "slug": "nairaleap-published-story",
        "title": "A Previously Published Story",
        "date": "March 4, 2026",
        "category": "Business",
        "categoryId": 3,
        "categoryPath": ["Business"],
        "tags": ["nigeria", "economy"],
        "excerpt": "Original excerpt.",
        "content": "<p>Original body with <strong>bold</strong> and a <a href='/x'>link</a>.</p>",
        "sourceUrl": "/articles/nairaleap-published-story",
        "image": None,
        "author": "NairaLeap Editorial",
        "status": "published",
        "publishAt": None,
        "createdAt": "2026-03-04T10:00:00.000Z",
        "updatedAt": "2026-03-04T10:00:00.000Z",
        "archivedAt": None,
        "deletedAt": None,
    }
    base.update(over)
    return base


print("=" * 70)
print("1. A previously published article can be edited and stays published")
print("=" * 70)
conn = build_db()
original = make_article()
upsert(conn, original)

row = find_override(conn, original["slug"])
check("published article is readable by slug", row is not None)
check("status is published", row and row["status"] == "published", row and row["status"])
check("original body preserved", row and "Original body" in row["content"])

# Admin opens it, changes the title and the body, saves as published.
edited = make_article(
    title="A Previously Published Story (Updated)",
    content="<p>Rewritten body.</p>",
    updatedAt="2026-12-04T12:00:00.000Z",
)
upsert(conn, edited)

row = find_override(conn, original["slug"])
check("edit persisted (title)", row["title"] == "A Previously Published Story (Updated)", row["title"])
check("edit persisted (body)", row["content"] == "<p>Rewritten body.</p>", row["content"])
check("still published after edit", row["status"] == "published", row["status"])
check("created_at preserved", row["created_at"] == "2026-03-04T10:00:00.000Z", row["created_at"])
check("updated_at advanced", row["updated_at"] == "2026-12-04T12:00:00.000Z", row["updated_at"])
check("publish date label preserved", row["date_label"] == "March 4, 2026", row["date_label"])
check("exactly one row (no duplicate)", conn.execute(
    "select count(*) c from editorial_articles where slug = ?", (original["slug"],)
).fetchone()["c"] == 1)

print()
print("=" * 70)
print("2. An untouched body keeps its original HTML byte for byte")
print("=" * 70)
# The editor sends originalContent when the admin did not touch the body.
untouched = make_article(
    title="A Previously Published Story (Updated)",
    content=original["content"],  # originalContent passed straight back
    updatedAt="2026-12-04T12:05:00.000Z",
)
upsert(conn, untouched)
row = find_override(conn, original["slug"])
check("HTML preserved exactly", row["content"] == original["content"], row["content"])
check("strong tag survived", "<strong>bold</strong>" in row["content"])
check("anchor survived", "<a href='/x'>link</a>" in row["content"])

print()
print("=" * 70)
print("3. A legacy/imported article becomes a managed override on first save")
print("=" * 70)
legacy_slug = "imported-wordpress-story"
check("legacy slug absent from D1 before save", legacy_slug not in existing_slugs(conn, [legacy_slug]))

# getLegacyArchiveRows would surface it from the feed; saving materialises it.
legacy_saved = make_article(
    id=1700000000001,
    slug=legacy_slug,
    title="Imported WordPress Story",
    author="Imported WordPress archive",
    content="<p>Imported body.</p>",
    createdAt="2026-12-04T12:10:00.000Z",
    updatedAt="2026-12-04T12:10:00.000Z",
)
upsert(conn, legacy_saved)
check("legacy slug now managed", legacy_slug in existing_slugs(conn, [legacy_slug]))
row = find_override(conn, legacy_slug)
check("legacy override is published", row["status"] == "published", row["status"])
check("legacy body stored", row["content"] == "<p>Imported body.</p>")

# Second save edits it in place.
legacy_edited = dict(legacy_saved)
legacy_edited["title"] = "Imported WordPress Story (Edited)"
legacy_edited["updatedAt"] = "2026-12-04T12:20:00.000Z"
upsert(conn, legacy_edited)
row = find_override(conn, legacy_slug)
check("legacy edit persisted", row["title"] == "Imported WordPress Story (Edited)", row["title"])
check("legacy still one row", conn.execute(
    "select count(*) c from editorial_articles where slug = ?", (legacy_slug,)
).fetchone()["c"] == 1)

print()
print("=" * 70)
print("4. Editing does not resurrect an archived or trashed article")
print("=" * 70)
archived = make_article(
    id=1700000000002, slug="archived-story", archivedAt="2026-11-01T00:00:00.000Z"
)
upsert(conn, archived)
# Save as draft: archivedAt must survive (coalesce keeps the existing value).
draft_save = dict(archived)
draft_save["status"] = "draft"
draft_save["archivedAt"] = None
draft_save["updatedAt"] = "2026-12-04T12:30:00.000Z"
upsert(conn, draft_save)
row = find_override(conn, "archived-story")
check("archived flag survives a draft save", row["archived_at"] is not None, row["archived_at"])

# Publishing is the one action that clears it.
pub_save = dict(archived)
pub_save["status"] = "published"
pub_save["archivedAt"] = None
pub_save["updatedAt"] = "2026-12-04T12:35:00.000Z"
upsert(conn, pub_save)
row = find_override(conn, "archived-story")
check("publishing clears the archived flag", row["archived_at"] is None, row["archived_at"])

print()
print("=" * 70)
print("5. The archive list exposes the edited article with its new content")
print("=" * 70)
rows = conn.execute(
    f"select {ARTICLE_COLUMNS} from editorial_articles "
    "where deleted_at is null and status = 'published' and archived_at is null "
    "order by coalesce(updated_at, created_at) desc, slug asc"
).fetchall()
slugs = [r["slug"] for r in rows]
check("edited article appears in the published archive", original["slug"] in slugs, slugs)
check("legacy override appears in the published archive", legacy_slug in slugs, slugs)
listed = next(r for r in rows if r["slug"] == original["slug"])
check("archive row carries the edited title", listed["title"].endswith("(Updated)"), listed["title"])
check("archive row carries full content", "Original body" in listed["content"])

print()
print("=" * 70)
if failures:
    print(f"RESULT: {len(failures)} FAILED of {checks} checks")
    for name in failures:
        print("  -", name)
    sys.exit(1)
print(f"RESULT: all {checks} checks passed")

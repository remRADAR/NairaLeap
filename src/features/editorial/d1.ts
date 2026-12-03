import type { EditorialPost } from "@/data/wordpressEditorial";
import { EDITORIAL_CATEGORIES } from "@/data/wordpressCategories";
import type { HomepageSettings, StudioAd, StudioArticle, StudioCategory } from "./studio";

const DEFAULT_HOMEPAGE_SETTINGS: HomepageSettings = {
  primaryTickerLabel: "Latest",
  secondaryTickerTaxonomy: "all",
  carouselTaxonomy: "all",
  carouselLimit: 5,
};

const DEFAULT_ADS: StudioAd[] = [
  {
    slot: "top",
    label: "Advertisement",
    imageUrl: "",
    clickUrl: "",
    altText: "Advertisement",
    enabled: true,
  },
  {
    slot: "bottom",
    label: "Advertisement",
    imageUrl: "",
    clickUrl: "",
    altText: "Advertisement",
    enabled: true,
  },
];

type EditorialArticleRow = {
  id: string;
  slug: string;
  title: string;
  date_label: string;
  category: string;
  category_id: number;
  category_path: string;
  category_ids: string;
  category_paths: string;
  tags: string;
  excerpt: string;
  content: string;
  source_url: string;
  image: string | null;
  author: string;
  status: "draft" | "scheduled" | "published";
  publish_at: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  deleted_at: string | null;
};

type EditorialCategoryRow = {
  id: number;
  name: string;
  slug: string;
  parent: number;
  count: number;
  path: string;
  source: "wordpress" | "studio";
};

type EditorialAdRow = {
  slot: "top" | "bottom";
  label: string;
  image_url: string | null;
  click_url: string | null;
  alt_text: string;
  enabled: number;
};

export type EditorialHomepage = {
  settings: HomepageSettings;
  ads: StudioAd[];
};

export type EditorialStudioState = EditorialHomepage & {
  articles: StudioArticle[];
  categories: StudioCategory[];
};

const getEnv = () =>
  (globalThis as typeof globalThis & { __env__?: { NAIRALEAP_DB?: D1Database } }).__env__;

export const getEditorialD1 = async (): Promise<D1Database | null> =>
  getEnv()?.NAIRALEAP_DB ?? null;

const parseJson = <T>(value: string, fallback: T): T => {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const rowToArticle = (row: EditorialArticleRow): StudioArticle => ({
  id: Number(row.id) || 0,
  slug: row.slug,
  title: row.title,
  date: row.date_label,
  category: row.category,
  categoryId: row.category_id,
  categoryPath: parseJson<string[]>(row.category_path, [row.category]),
  categoryIds: parseJson<number[]>(row.category_ids, [row.category_id]),
  categoryPaths: parseJson<string[][]>(row.category_paths, [
    parseJson<string[]>(row.category_path, [row.category]),
  ]),
  tags: parseJson<string[]>(row.tags, []),
  excerpt: row.excerpt,
  content: row.content,
  sourceUrl: row.source_url,
  image: row.image ?? undefined,
  status: row.status,
  author: row.author,
  publishAt: row.publish_at ?? undefined,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  archivedAt: row.archived_at ?? undefined,
  deletedAt: row.deleted_at ?? undefined,
  source: "studio",
});

const rowToCategory = (row: EditorialCategoryRow): StudioCategory => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  parent: row.parent,
  count: row.count,
  path: parseJson<string[]>(row.path, [row.name]),
  source: row.source,
});

const rowToAd = (row: EditorialAdRow): StudioAd => ({
  slot: row.slot,
  label: row.label,
  imageUrl: row.image_url ?? "",
  clickUrl: row.click_url ?? "",
  altText: row.alt_text,
  enabled: row.enabled === 1,
});

// Bulk-aware projection. Every article read by the studio and the public site goes through
// this column list so a new lifecycle column only has to be added in one place.
const ARTICLE_COLUMNS = `id, slug, title, date_label, category, category_id, category_path,
  category_ids, category_paths, tags, excerpt, content, source_url, image, author, status,
  publish_at, created_at, updated_at, archived_at, deleted_at`;

// Public feed: published, not archived, not deleted. Archived stories stay reachable by direct
// URL but drop out of every listing, which is exactly what the admin archive toggle means.
export const listEditorialArticles = async (db: D1Database): Promise<StudioArticle[]> => {
  const result = await db
    .prepare(
      `select ${ARTICLE_COLUMNS}
         from editorial_articles
        where status = 'published' and archived_at is null and deleted_at is null
        order by updated_at desc
        limit 500`,
    )
    .all<EditorialArticleRow>();
  return result.results.map(rowToArticle);
};

// Studio list: lifecycle-aware instead of status-blind. Drafts, scheduled posts and every
// admin-authored published article belong in the admin archive, but archived and trashed rows
// are only returned when the caller asks for them.
export type StudioArticleScope = {
  includeDrafts?: boolean;
  includeArchived?: boolean;
  includeDeleted?: boolean;
  limit?: number;
};

export const listStudioEditorialArticles = async (
  db: D1Database,
  scope: StudioArticleScope = {},
): Promise<StudioArticle[]> => {
  const clauses = ["1 = 1"];
  if (!scope.includeDrafts) clauses.push("status = 'published'");
  if (!scope.includeArchived) clauses.push("archived_at is null");
  if (!scope.includeDeleted) clauses.push("deleted_at is null");
  const limit = Math.min(Math.max(scope.limit ?? 500, 1), 2000);
  const result = await db
    .prepare(
      `select ${ARTICLE_COLUMNS}
         from editorial_articles
        where ${clauses.join(" and ")}
        order by coalesce(updated_at, created_at) desc
        limit ${limit}`,
    )
    .all<EditorialArticleRow>();
  return result.results.map(rowToArticle);
};

// Published rows still include archived articles so `findEditorialArticleOverride` behaviour is
// unchanged for the public article route.
export const listAllEditorialArticles = async (db: D1Database): Promise<StudioArticle[]> => {
  const result = await db
    .prepare(
      `select ${ARTICLE_COLUMNS}
         from editorial_articles
        where deleted_at is null
        order by updated_at desc
        limit 500`,
    )
    .all<EditorialArticleRow>();
  return result.results.map(rowToArticle);
};

export const findEditorialArticle = async (
  db: D1Database,
  slug: string,
): Promise<StudioArticle | null> => {
  const row = await db
    .prepare(
      `select ${ARTICLE_COLUMNS}
         from editorial_articles
        where slug = ?1 and status = 'published' and deleted_at is null
         limit 1`,
    )
    .bind(slug)
    .first<EditorialArticleRow>();
  return row ? rowToArticle(row) : null;
};

export const findEditorialArticleOverride = async (
  db: D1Database,
  slug: string,
): Promise<StudioArticle | null> => {
  const row = await db
    .prepare(
      `select ${ARTICLE_COLUMNS}
         from editorial_articles
        where slug = ?1 and deleted_at is null
        limit 1`,
    )
    .bind(slug)
    .first<EditorialArticleRow>();
  return row ? rowToArticle(row) : null;
};

export const publishDueEditorialArticles = async (db: D1Database): Promise<number> => {
  const result = await db
    .prepare(
      `update editorial_articles
          set status = 'published', updated_at = ?1
        where status = 'scheduled' and publish_at is not null and publish_at <= ?1
          and archived_at is null and deleted_at is null`,
    )
    .bind(new Date().toISOString())
    .run();
  return result.meta.changes ?? 0;
};

export const upsertEditorialArticle = async (db: D1Database, article: StudioArticle) => {
  await db
    .prepare(
      `insert into editorial_articles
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
         archived_at = coalesce(excluded.archived_at, editorial_articles.archived_at),
         deleted_at = coalesce(excluded.deleted_at, editorial_articles.deleted_at)`,
    )
    .bind(
      article.id,
      article.slug,
      article.title,
      article.date,
      article.category,
      article.categoryId,
      JSON.stringify(article.categoryPath),
      JSON.stringify(article.categoryIds ?? [article.categoryId]),
      JSON.stringify(article.categoryPaths ?? [article.categoryPath]),
      JSON.stringify(article.tags),
      article.excerpt,
      article.content,
      article.sourceUrl,
      article.image ?? null,
      article.author,
      article.status,
      article.publishAt ?? null,
      article.createdAt ?? article.updatedAt,
      article.updatedAt,
      article.archivedAt ?? null,
      article.deletedAt ?? null,
    )
    .run();
};

const BULK_ACTION_LIMIT = 200;

/** Trim, de-duplicate and bound the slugs a bulk action may touch. */
export const normalizeBulkSlugs = (slugs: readonly string[]): string[] =>
  Array.from(
    new Set(slugs.map((slug) => slug?.trim()).filter((slug): slug is string => Boolean(slug))),
  ).slice(0, BULK_ACTION_LIMIT);

/**
 * One prepared statement per distinct slug. D1 has no multi-statement transaction helper in this
 * stack, so each update is scoped by slug and reports its own change count; the caller receives
 * per-slug results so a partial failure is visible in the admin archive instead of silent.
 */
const runBulkBySlug = async (
  db: D1Database,
  slugs: readonly string[],
  sql: string,
  extraBinds: (string | null)[] = [],
): Promise<{ updated: string[]; skipped: string[] }> => {
  const updated: string[] = [];
  const skipped: string[] = [];
  const now = new Date().toISOString();
  for (const slug of normalizeBulkSlugs(slugs)) {
    try {
      const result = await db
        .prepare(sql)
        .bind(now, ...extraBinds, slug)
        .run();
      if ((result.meta.changes ?? 0) > 0) updated.push(slug);
      else skipped.push(slug);
    } catch {
      skipped.push(slug);
    }
  }
  return { updated, skipped };
};

export const bulkPublishEditorialArticles = (db: D1Database, slugs: readonly string[]) =>
  runBulkBySlug(
    db,
    slugs,
    `update editorial_articles
        set status = 'published', publish_at = null, archived_at = null, deleted_at = null,
            updated_at = ?1
      where slug = ?2 and deleted_at is null`,
  );

export const bulkUnpublishEditorialArticles = (db: D1Database, slugs: readonly string[]) =>
  runBulkBySlug(
    db,
    slugs,
    `update editorial_articles
        set status = 'draft', publish_at = null, updated_at = ?1
      where slug = ?2 and status <> 'draft' and deleted_at is null`,
  );

export const bulkArchiveEditorialArticles = (db: D1Database, slugs: readonly string[]) =>
  runBulkBySlug(
    db,
    slugs,
    `update editorial_articles
        set archived_at = ?1, updated_at = ?1
      where slug = ?2 and archived_at is null and deleted_at is null`,
  );

export const bulkRestoreArchivedEditorialArticles = (db: D1Database, slugs: readonly string[]) =>
  runBulkBySlug(
    db,
    slugs,
    `update editorial_articles
        set archived_at = null, updated_at = ?1
      where slug = ?2 and archived_at is not null and deleted_at is null`,
  );

export const bulkDeleteEditorialArticles = (db: D1Database, slugs: readonly string[]) =>
  runBulkBySlug(
    db,
    slugs,
    `update editorial_articles
        set deleted_at = ?1, updated_at = ?1
      where slug = ?2 and deleted_at is null`,
  );

export const bulkRestoreDeletedEditorialArticles = (db: D1Database, slugs: readonly string[]) =>
  runBulkBySlug(
    db,
    slugs,
    `update editorial_articles
        set deleted_at = null, updated_at = ?1
      where slug = ?2 and deleted_at is not null`,
  );

/** Assign or clear the primary category for many articles at once. */
export const bulkRetagEditorialArticles = async (
  db: D1Database,
  slugs: readonly string[],
  category: { id: number; name: string; path: string[] },
): Promise<{ updated: string[]; skipped: string[] }> => {
  const updated: string[] = [];
  const skipped: string[] = [];
  const now = new Date().toISOString();
  for (const slug of normalizeBulkSlugs(slugs)) {
    try {
      const result = await db
        .prepare(
          `update editorial_articles
              set category = ?1, category_id = ?2, category_path = ?3,
                  category_ids = ?4, category_paths = ?5, updated_at = ?6
            where slug = ?7 and deleted_at is null`,
        )
        .bind(
          category.name,
          category.id,
          JSON.stringify(category.path),
          JSON.stringify([category.id]),
          JSON.stringify([category.path]),
          now,
          slug,
        )
        .run();
      if ((result.meta.changes ?? 0) > 0) updated.push(slug);
      else skipped.push(slug);
    } catch {
      skipped.push(slug);
    }
  }
  return { updated, skipped };
};

/** Distinct author names for the archive's author facet. */
export const listEditorialAuthors = async (db: D1Database): Promise<string[]> => {
  const result = await db
    .prepare(
      "select distinct author from editorial_articles where deleted_at is null order by author asc limit 200",
    )
    .all<{ author: string }>();
  return result.results.map((row) => row.author).filter(Boolean);
};

export const readEditorialHomepage = async (db: D1Database): Promise<EditorialHomepage> => {
  const [settingsResult, adsResult] = await Promise.all([
    db
      .prepare("select key, value from editorial_settings where key = 'homepage'")
      .all<{ key: string; value: string }>(),
    db
      .prepare(
        `select slot, label, image_url, click_url, alt_text, enabled
           from editorial_ads
          order by case slot when 'top' then 0 else 1 end
          limit 2`,
      )
      .all<EditorialAdRow>(),
  ]);
  const settings = {
    ...DEFAULT_HOMEPAGE_SETTINGS,
    ...parseJson<Partial<HomepageSettings>>(settingsResult.results[0]?.value ?? "{}", {}),
  };
  const adsBySlot = new Map(adsResult.results.map((row) => [row.slot, rowToAd(row)]));
  return {
    settings,
    ads: DEFAULT_ADS.map((ad) => adsBySlot.get(ad.slot) ?? ad),
  };
};

export const writeEditorialHomepage = async (
  db: D1Database,
  homepage: EditorialHomepage,
): Promise<void> => {
  const now = new Date().toISOString();
  await db
    .prepare(
      `insert into editorial_settings (key, value, updated_at) values ('homepage', ?1, ?2)
       on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(JSON.stringify(homepage.settings), now)
    .run();
  for (const ad of homepage.ads) {
    await db
      .prepare(
        `insert into editorial_ads (slot, label, image_url, click_url, alt_text, enabled, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         on conflict(slot) do update set label = excluded.label, image_url = excluded.image_url,
           click_url = excluded.click_url, alt_text = excluded.alt_text,
           enabled = excluded.enabled, updated_at = excluded.updated_at`,
      )
      .bind(
        ad.slot,
        ad.label,
        ad.imageUrl || null,
        ad.clickUrl || null,
        ad.altText,
        ad.enabled ? 1 : 0,
        now,
      )
      .run();
  }
};

export const listEditorialCategories = async (db: D1Database): Promise<StudioCategory[]> => {
  const result = await db
    .prepare(
      "select id, name, slug, parent, count, path, source from editorial_categories order by path limit 1000",
    )
    .all<EditorialCategoryRow>();
  return result.results.map(rowToCategory);
};

export const upsertEditorialCategory = async (db: D1Database, category: StudioCategory) => {
  await db
    .prepare(
      `insert into editorial_categories (id, name, slug, parent, count, path, source, updated_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       on conflict(id) do update set name = excluded.name, slug = excluded.slug,
         parent = excluded.parent, count = excluded.count, path = excluded.path,
         source = excluded.source, updated_at = excluded.updated_at`,
    )
    .bind(
      category.id,
      category.name,
      category.slug,
      category.parent,
      category.count,
      JSON.stringify(category.path),
      category.source,
      new Date().toISOString(),
    )
    .run();
};

export const deleteEditorialCategory = async (db: D1Database, id: number) => {
  await db
    .prepare("delete from editorial_categories where id = ?1 and source = 'studio'")
    .bind(id)
    .run();
};

export const mergeCategories = (saved: StudioCategory[]): StudioCategory[] => {
  const byId = new Map<number, StudioCategory>(
    EDITORIAL_CATEGORIES.map((category) => [
      category.id,
      { ...category, source: "wordpress" as const },
    ]),
  );
  for (const category of saved) byId.set(category.id, category);
  return Array.from(byId.values()).sort((a, b) => a.path.join("/").localeCompare(b.path.join("/")));
};

export const toEditorialSummary = (post: EditorialPost): EditorialPost => ({
  ...post,
  content: "",
});

export type EditorialViewCounts = Record<string, number>;

export const listEditorialViewCounts = async (db: D1Database): Promise<EditorialViewCounts> => {
  const result = await db
    .prepare("select slug, views from editorial_article_views order by views desc limit 2000")
    .all<{ slug: string; views: number }>();
  return Object.fromEntries(result.results.map((row) => [row.slug, Number(row.views) || 0]));
};

export const incrementEditorialView = async (db: D1Database, slug: string): Promise<void> => {
  await db
    .prepare(
      `insert into editorial_article_views (slug, views, updated_at) values (?1, 1, ?2)
       on conflict(slug) do update set views = views + 1, updated_at = excluded.updated_at`,
    )
    .bind(slug, new Date().toISOString())
    .run();
};

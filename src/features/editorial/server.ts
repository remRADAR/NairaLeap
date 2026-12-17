import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { EDITORIAL_POSTS, type EditorialPost } from "@/data/wordpressEditorial";
import { EDITORIAL_CATEGORIES } from "@/data/wordpressCategories";
import { withEditorialImageFallbacks } from "@/features/editorial/images";
import {
  bulkArchiveEditorialArticles,
  bulkDeleteEditorialArticles,
  bulkPublishEditorialArticles,
  bulkRestoreArchivedEditorialArticles,
  bulkRestoreDeletedEditorialArticles,
  bulkRetagEditorialArticles,
  bulkUnpublishEditorialArticles,
  deleteEditorialCategory,
  findEditorialArticleOverride,
  getEditorialD1,
  incrementEditorialView,
  listAllEditorialArticles,
  listEditorialCategories,
  listEditorialViewCounts,
  listExistingEditorialSlugs,
  listStudioArchiveSlugs,
  listStudioEditorialArticles,
  mergeCategories,
  readEditorialHomepage,
  readStudioArchiveCounts,
  readStudioArchivePage,
  isStudioArchiveLifecycle,
  type StudioArchiveLifecycle,
  toEditorialSummary,
  upsertEditorialArticle,
  upsertEditorialCategory,
  writeEditorialHomepage,
  type EditorialHomepage,
} from "./d1";
import {
  DEFAULT_HOMEPAGE_SETTINGS,
  DEFAULT_STUDIO_ADS,
  type HomepageSettings,
  type StudioAd,
  type StudioArticle,
  type StudioCategory,
} from "./studio";
import { decodeHtmlEntities } from "@/lib/html-text";
import { getSupabaseServerClient } from "@/lib/supabase/server";

type WordPressTerm = { id?: number; name?: string; taxonomy?: string };
type WordPressPost = {
  id?: number;
  slug?: string;
  date?: string;
  link?: string;
  title?: { rendered?: string };
  excerpt?: { rendered?: string };
  content?: { rendered?: string };
  categories?: number[];
  tags?: number[];
  _embedded?: {
    "wp:term"?: WordPressTerm[][];
    "wp:featuredmedia"?: Array<{ source_url?: string; alt_text?: string }>;
  };
};

// Tag stripping happens before decoding so encoded markup stays inert text.
const stripHtml = (value: string) =>
  decodeHtmlEntities(
    value
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
const getTerms = (post: WordPressPost) =>
  (post._embedded?.["wp:term"] ?? []).flat().filter((term) => term.name);
const getTermNames = (post: WordPressPost, taxonomy: string) =>
  getTerms(post)
    .filter((term) => term.taxonomy === taxonomy)
    .map((term) => term.name as string);
const toDateLabel = (value: string | undefined) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(
        date,
      );
};
const normalizePost = (post: WordPressPost, index: number): EditorialPost | null => {
  const title = stripHtml(post.title?.rendered ?? "");
  const slug = post.slug?.trim();
  if (!title || !slug) return null;
  const categories = getTermNames(post, "category");
  const tags = getTermNames(post, "post_tag");
  const categoryPath = categories.length > 0 ? categories : ["Indicators"];
  return {
    id: post.id ?? index,
    slug,
    title,
    date: toDateLabel(post.date),
    category: categoryPath.at(-1) ?? "Indicators",
    categoryId: post.categories?.[0] ?? 0,
    categoryPath,
    tags,
    excerpt: stripHtml(post.excerpt?.rendered ?? ""),
    content: post.content?.rendered ?? "",
    sourceUrl: post.link ?? `/articles/${slug}`,
    image: post._embedded?.["wp:featuredmedia"]?.[0]?.source_url,
  };
};

const getWordPressPosts = async (): Promise<EditorialPost[]> => {
  const baseUrl = import.meta.env.VITE_WORDPRESS_API_URL?.trim();
  if (!baseUrl) return EDITORIAL_POSTS;
  const endpoint = new URL(baseUrl);
  endpoint.searchParams.set("_embed", "1");
  endpoint.searchParams.set(
    "_fields",
    "id,slug,date,link,title,excerpt,content,categories,tags,_embedded",
  );
  endpoint.searchParams.set("per_page", "24");
  endpoint.searchParams.set("orderby", "date");
  endpoint.searchParams.set("order", "desc");
  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return EDITORIAL_POSTS;
    const payload = (await response.json()) as unknown;
    if (!Array.isArray(payload)) return EDITORIAL_POSTS;
    const posts = payload
      .map((post, index) => normalizePost(post as WordPressPost, index))
      .filter((post): post is EditorialPost => post !== null);
    return posts.length > 0 ? posts : EDITORIAL_POSTS;
  } catch {
    return EDITORIAL_POSTS;
  }
};

const toSortableDate = (label: string | undefined) => {
  if (!label) return 0;
  const time = new Date(label).getTime();
  return Number.isNaN(time) ? 0 : time;
};

// Cypress creates uniquely named fixtures so its cleanup can find them. A previous run left
// published fixtures in the shared editorial database, which made those test titles public.
// Keep this guard at the public boundary rather than deleting rows so Admin Studio can still
// inspect and remove the orphaned fixtures safely.
const isCypressFixtureTitle = (title: string | undefined) =>
  /^CYPRESS-(?:PUBLISH|DELETE)-/i.test(title?.trim() ?? "");

// Saved studio articles take precedence over the imported archive, but the merged feed
// must stay in reverse-chronological order so the hero is always the newest story.
const mergePublishedArticles = (base: EditorialPost[], saved: StudioArticle[]) => {
  const publicSaved = saved.filter((post) => !isCypressFixtureTitle(post.title));
  const savedBySlug = new Map(publicSaved.map((post) => [post.slug, post]));
  const remaining = base.filter((post) => !savedBySlug.has(post.slug));
  return [
    ...publicSaved.filter(
      (post) => post.status === "published" && !post.archivedAt && !post.deletedAt,
    ),
    ...remaining,
  ].sort((a, b) => toSortableDate(b.date) - toSortableDate(a.date));
};

const toLegacyStudioArticle = (post: EditorialPost): StudioArticle => ({
  ...post,
  status: "published",
  author: "Imported WordPress archive",
  updatedAt: "",
  source: "legacy",
});

export const getEditorialPosts = createServerFn({ method: "GET" }).handler(async () => {
  const base = await getWordPressPosts();
  const db = await getEditorialD1();
  if (!db) return withEditorialImageFallbacks(base.map(toEditorialSummary));
  const saved = await listAllEditorialArticles(db);
  return withEditorialImageFallbacks(mergePublishedArticles(base, saved).map(toEditorialSummary));
});

/**
 * Reader statistics for the admin dashboard.
 *
 * These used to be rendered on the public homepage as a per-article eye count. They are
 * admin-only now: the dashboard shows the total and the most-read articles so the editor can
 * see which stories are being read. The data is per-article view counts only — there is no
 * referrer, country or session data stored, so "where visitors come from" cannot be derived
 * from it.
 *
 * Additive analytics: if the views migration has not been applied yet the dashboard still
 * renders, it just reports zero instead of failing the request.
 */
export const getAdminReaderStats = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const db = await getEditorialD1();
  if (!db)
    return { total: 0, articles: [] as Array<{ slug: string; title: string; views: number }> };
  try {
    const counts = await listEditorialViewCounts(db);
    const entries = Object.entries(counts);
    const total = entries.reduce((sum, [, views]) => sum + views, 0);
    // Titles come from the same merged set the archive uses, so an imported story and a studio
    // article are both labelled correctly. A slug with no matching article still counts toward
    // the total but is not listed.
    const [posts, saved] = await Promise.all([getWordPressPosts(), listAllEditorialArticles(db)]);
    const titles = new Map<string, string>();
    for (const post of posts) titles.set(post.slug, post.title);
    for (const article of saved) titles.set(article.slug, article.title);
    const articles = entries
      .map(([slug, views]) => ({ slug, title: titles.get(slug) ?? slug, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);
    return { total, articles };
  } catch {
    return { total: 0, articles: [] as Array<{ slug: string; title: string; views: number }> };
  }
});

const editorialPostInput = z.object({ slug: z.string().min(1).max(240) });

export const recordEditorialView = createServerFn({ method: "POST" })
  .validator((input: unknown) => editorialPostInput.parse(input))
  .handler(async ({ data }) => {
    const db = await getEditorialD1();
    if (!db) return { recorded: false };
    try {
      await incrementEditorialView(db, data.slug);
      return { recorded: true };
    } catch {
      return { recorded: false };
    }
  });
export const getEditorialPostBySlug = createServerFn({ method: "GET" })
  .validator((input: unknown) => editorialPostInput.parse(input))
  .handler(async ({ data }) => {
    const db = await getEditorialD1();
    const override = db ? await findEditorialArticleOverride(db, data.slug) : null;
    if (override) {
      // Archived stories stay readable by direct URL; trashed ones must 404.
      if (
        override.status !== "published" ||
        override.deletedAt ||
        isCypressFixtureTitle(override.title)
      )
        return null;
      return withEditorialImageFallbacks([override])[0] ?? null;
    }
    const base = await getWordPressPosts();
    const post = base.find((item) => item.slug === data.slug);
    return post ? (withEditorialImageFallbacks([post])[0] ?? null) : null;
  });

/**
 * Bulk actions only update rows that already exist in `editorial_articles`, so an imported
 * WordPress story the admin never opened is silently "skipped". For delete and archive that is
 * wrong: those are the only way to take an imported story down. Materialise a row for each chosen
 * imported slug that has no managed row yet, then let the normal bulk SQL act on it.
 *
 * The archive merges imported stories in as `source: "legacy"`, so the row is written as the same
 * article it showed; `upsertEditorialArticle` keeps the existing lifecycle flags on conflict.
 */
const materializeImportedSlugs = async (db: D1Database, slugs: string[]): Promise<string[]> => {
  const existing = await listExistingEditorialSlugs(db, slugs);
  const missing = slugs.filter((slug) => !existing.has(slug));
  if (missing.length === 0) return slugs;
  const posts = await getWordPressPosts();
  for (const slug of missing) {
    const post = posts.find((item) => item.slug === slug);
    if (!post) continue;
    try {
      await upsertEditorialArticle(db, toLegacyStudioArticle(post));
    } catch {
      // Leave the slug untouched; the bulk SQL will report it as skipped instead of failing.
    }
  }
  return slugs;
};

const requireAdmin = async () => {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.app_metadata?.role !== "admin") {
    throw new Error("You must be an admin to manage editorial content.");
  }
  return data.user;
};

export const getEditorialHomepage = createServerFn({ method: "GET" }).handler(async () => {
  const db = await getEditorialD1();
  if (!db) return { settings: DEFAULT_HOMEPAGE_SETTINGS, ads: DEFAULT_STUDIO_ADS };
  return readEditorialHomepage(db);
});

/**
 * Imported WordPress stories that are not yet managed studio rows. They are read-only in the
 * archive until an admin opens one and saves it, which creates a studio override.
 *
 * This set is bounded (the WordPress feed is capped at 24 posts, and the static fallback is a
 * fixed array), so it can be merged into a server-paged archive without a row ceiling. Imported
 * stories are always published, so they only ever belong to the "all" and "published" filters.
 */
const getLegacyArchiveRows = async (
  db: D1Database | null,
  lifecycle: StudioArchiveLifecycle,
  query: string,
): Promise<StudioArticle[]> => {
  if (lifecycle !== "all" && lifecycle !== "published") return [];
  const posts = await getWordPressPosts();
  const existing = db
    ? await listExistingEditorialSlugs(
        db,
        posts.map((post) => post.slug),
      )
    : new Set<string>();
  const needle = query.trim().toLowerCase();
  return posts
    .filter((post) => !existing.has(post.slug))
    .map(toLegacyStudioArticle)
    .filter(
      (article) =>
        !needle ||
        [article.title, article.category, article.author, ...article.tags].some((value) =>
          value.toLowerCase().includes(needle),
        ),
    )
    .sort((a, b) => toSortableDate(b.date) - toSortableDate(a.date));
};

const archivePageInput = z.object({
  lifecycle: z.string().optional(),
  query: z.string().max(240).optional(),
  page: z.number().int().min(1).max(100_000).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

/**
 * One page of the admin archive, paged in SQL.
 *
 * Managed studio rows come from D1 with a real `count(*)` total, so the archive has no row
 * ceiling. Imported WordPress stories are appended after the managed rows (they are read-only and
 * always published), and the page window is assembled across the two so a page that straddles the
 * boundary is still exactly `pageSize` rows.
 */
export const getEditorialArchivePage = createServerFn({ method: "GET" })
  .validator((input: unknown) => archivePageInput.parse(input ?? {}))
  .handler(async ({ data }) => {
    await requireAdmin();
    const lifecycle: StudioArchiveLifecycle = isStudioArchiveLifecycle(data.lifecycle)
      ? data.lifecycle
      : "all";
    const query = data.query ?? "";
    const pageSize = data.pageSize ?? 10;
    const page = data.page ?? 1;
    const db = await getEditorialD1();
    if (!db) {
      const legacy = await getLegacyArchiveRows(null, lifecycle, query);
      const start = (page - 1) * pageSize;
      return {
        articles: legacy.slice(start, start + pageSize),
        total: legacy.length,
        page,
        pageSize,
        counts: {
          all: legacy.length,
          published: legacy.length,
          scheduled: 0,
          draft: 0,
          archived: 0,
          trashed: 0,
        } satisfies Record<StudioArchiveLifecycle, number>,
      };
    }
    const [managed, legacy, managedCounts] = await Promise.all([
      readStudioArchivePage(db, { lifecycle, query, page, pageSize }),
      getLegacyArchiveRows(db, lifecycle, query),
      readStudioArchiveCounts(db),
    ]);
    const total = managed.total + legacy.length;
    // Managed rows occupy [0, managed.total); legacy rows follow. Assemble the window across the
    // boundary so the last managed page and the first legacy page are not short.
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    const articles = [...managed.articles];
    if (end > managed.total) {
      const legacyStart = Math.max(0, start - managed.total);
      const legacyEnd = end - managed.total;
      articles.push(...legacy.slice(legacyStart, legacyEnd));
    }
    const counts = {
      ...managedCounts,
      all: managedCounts.all + legacy.length,
      published: managedCounts.published + legacy.length,
    };
    return { articles, total, page, pageSize, counts };
  });

/**
 * Every slug matching the current filter and search, for "select all in this filter".
 *
 * Slugs only, so this stays small. The bulk endpoint bounds how many rows one action may touch,
 * so the result reports `truncated` when the filter holds more than the cap — the UI says so
 * rather than silently acting on a subset.
 */
export const listEditorialArchiveSlugs = createServerFn({ method: "GET" })
  .validator((input: unknown) => archivePageInput.parse(input ?? {}))
  .handler(async ({ data }) => {
    await requireAdmin();
    const lifecycle: StudioArchiveLifecycle = isStudioArchiveLifecycle(data.lifecycle)
      ? data.lifecycle
      : "all";
    const query = data.query ?? "";
    const db = await getEditorialD1();
    const legacy = await getLegacyArchiveRows(db, lifecycle, query);
    if (!db) {
      return {
        slugs: legacy.map((article) => article.slug),
        total: legacy.length,
        truncated: false,
      };
    }
    const managed = await listStudioArchiveSlugs(db, { lifecycle, query, limit: 2000 });
    const slugs = [...managed.slugs, ...legacy.map((article) => article.slug)];
    const total = managed.total + legacy.length;
    return { slugs, total, truncated: total > slugs.length };
  });

/**
 * The studio shell: homepage settings, taxonomy and the per-lifecycle totals. The article list is
 * no longer part of this payload — it is fetched a page at a time by `getEditorialArchivePage`,
 * which is what removed the old 2000-row ceiling.
 */
export const getEditorialStudioState = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const db = await getEditorialD1();
  const homepage = db
    ? await readEditorialHomepage(db)
    : { settings: DEFAULT_HOMEPAGE_SETTINGS, ads: DEFAULT_STUDIO_ADS };
  const [categories, managedCounts, legacy] = db
    ? await Promise.all([
        listEditorialCategories(db),
        readStudioArchiveCounts(db),
        getLegacyArchiveRows(db, "all", ""),
      ])
    : [[], { all: 0, published: 0, scheduled: 0, draft: 0, archived: 0, trashed: 0 }, []];
  return {
    ...homepage,
    categories: mergeCategories(categories),
    counts: {
      ...managedCounts,
      all: managedCounts.all + legacy.length,
      published: managedCounts.published + legacy.length,
    } satisfies Record<StudioArchiveLifecycle, number>,
  };
});

const studioCategoryInput = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
  parent: z.number(),
  count: z.number(),
  path: z.array(z.string()),
  source: z.enum(["wordpress", "studio"]),
});
const articleInput = z.object({
  id: z.number().optional(),
  slug: z.string().trim().min(1).max(240).optional(),
  status: z.enum(["draft", "scheduled", "published"]).default("draft"),
  publishAt: z.string().datetime().optional(),
  title: z.string().trim().min(1).max(240),
  category: studioCategoryInput,
  categories: z.array(studioCategoryInput).min(1).max(50).optional(),
  // Imported WordPress excerpts run up to ~5,000 characters and tags up to 200. The old
  // 600/100 ceilings rejected 22 legacy articles outright when an admin opened one and saved.
  excerpt: z.string().max(5_000),
  content: z.string().min(1).max(500_000),
  /**
   * The article's stored HTML, sent only when the admin did not change the body. The editor
   * textarea holds derived plain text, so re-wrapping that text would flatten headings, lists
   * and links on every save. Passing the original back keeps an untouched body byte for byte.
   */
  originalContent: z.string().max(500_000).optional(),
  /** The article's existing publish date, so editing does not rewrite it to today. */
  date: z.string().trim().max(120).optional(),
  tags: z.array(z.string().max(240)).max(50),
  image: z.string().max(1_500_000).optional(),
  author: z.string().trim().max(120),
});
export const saveEditorialArticle = createServerFn({ method: "POST" })
  .validator((input: unknown) => articleInput.parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const now = new Date();
    const categories = data.categories?.length ? data.categories : [data.category];
    const primaryCategory = categories[0];
    const slug =
      data.slug ||
      data.title
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") ||
      `article-${now.getTime()}`;
    const article: StudioArticle = {
      id: data.id ?? now.getTime(),
      slug,
      title: data.title,
      // Keep the article's own publish date when editing. Only a new article gets today's date,
      // otherwise every edit would silently rewrite when the story was published.
      date:
        data.date ||
        new Intl.DateTimeFormat("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        }).format(now),
      category: primaryCategory.name,
      categoryId: primaryCategory.id,
      categoryPath: primaryCategory.path,
      categoryIds: categories.map((category) => category.id),
      categoryPaths: categories.map((category) => category.path),
      tags: Array.from(new Set(data.tags.filter(Boolean))),
      excerpt: data.excerpt.trim() || data.content.slice(0, 180),
      // An unchanged body is passed back as its original HTML, so headings, lists and links
      // survive an edit. A body the admin actually rewrote is re-wrapped from its plain text.
      content: data.originalContent ?? `<p>${data.content.trim().replace(/\n+/g, "</p><p>")}</p>`,
      sourceUrl: `/articles/${slug}`,
      image: data.image?.trim() || undefined,
      status: data.status,
      author: data.author || "NairaLeap Editorial",
      publishAt: data.status === "scheduled" ? data.publishAt : undefined,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      source: "studio",
    };
    if (article.status === "scheduled" && !article.publishAt) {
      throw new Error("Choose a future publish time for scheduled articles.");
    }
    if (
      article.status === "scheduled" &&
      new Date(article.publishAt ?? "").getTime() <= now.getTime()
    ) {
      throw new Error("Scheduled publish time must be in the future.");
    }
    const db = await getEditorialD1();
    if (!db) throw new Error("Editorial persistence is not configured in this deployment.");
    // Re-read the row so an edit keeps its original creation date and never silently resurrects
    // an archived or trashed article. Publishing is the one action that clears the archive flag.
    const existing = await findEditorialArticleOverride(db, slug);
    const persisted: StudioArticle = {
      ...article,
      createdAt: existing?.createdAt || article.createdAt,
      archivedAt: data.status === "published" ? undefined : existing?.archivedAt,
      deletedAt: existing?.deletedAt,
    };
    await upsertEditorialArticle(db, persisted);
    return { article: persisted };
  });
export const publishEditorialArticle = saveEditorialArticle;

const homepageInput = z.object({
  settings: z.object({
    primaryTickerLabel: z.string().trim().min(1).max(80),
    secondaryTickerTaxonomy: z.string().max(160),
    carouselTaxonomy: z.string().max(160),
    carouselLimit: z.number().int().min(3).max(5000),
  }),
  ads: z
    .array(
      z.object({
        slot: z.enum(["top", "bottom"]),
        label: z.string().trim().min(1).max(80),
        imageUrl: z.string().max(1_500_000),
        clickUrl: z.string().max(1000),
        altText: z.string().trim().min(1).max(160),
        enabled: z.boolean(),
      }),
    )
    .length(2),
});
export const saveEditorialHomepage = createServerFn({ method: "POST" })
  .validator((input: unknown) => homepageInput.parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getEditorialD1();
    if (!db) throw new Error("Editorial persistence is not configured in this deployment.");
    const homepage: EditorialHomepage = { settings: data.settings, ads: data.ads as StudioAd[] };
    await writeEditorialHomepage(db, homepage);
    return homepage;
  });

const categoryInput = z.object({
  id: z.number().int(),
  name: z.string().trim().min(1).max(160),
  slug: z.string().min(1).max(180),
  parent: z.number().int(),
  count: z.number().int().min(0),
  path: z.array(z.string()).min(1),
  source: z.enum(["wordpress", "studio"]),
});
export const saveEditorialCategory = createServerFn({ method: "POST" })
  .validator((input: unknown) => categoryInput.parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getEditorialD1();
    if (!db) throw new Error("Editorial persistence is not configured in this deployment.");
    await upsertEditorialCategory(db, data as StudioCategory);
    return data;
  });
export const removeEditorialCategory = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.number().int() }).parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getEditorialD1();
    if (!db) throw new Error("Editorial persistence is not configured in this deployment.");
    await deleteEditorialCategory(db, data.id);
    return { ok: true };
  });

export type EditorialBulkAction =
  | "publish"
  | "unpublish"
  | "archive"
  | "unarchive"
  | "delete"
  | "restore"
  | "retag";

const bulkActionInput = z.object({
  action: z.enum(["publish", "unpublish", "archive", "unarchive", "delete", "restore", "retag"]),
  slugs: z.array(z.string().trim().min(1).max(240)).min(1).max(200),
  category: studioCategoryInput.pick({ id: true, name: true, path: true }).optional(),
});

/**
 * One endpoint for every archive bulk action so the UI cannot drift from the persistence rules.
 * Each slug is updated independently and every result is reported back, so a partly-failed bulk
 * run shows exactly which rows were skipped instead of claiming success for all of them.
 */
export const runEditorialBulkAction = createServerFn({ method: "POST" })
  .validator((input: unknown) => bulkActionInput.parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getEditorialD1();
    if (!db) throw new Error("Editorial persistence is not configured in this deployment.");
    const slugs = Array.from(new Set(data.slugs));
    // Delete, archive and retag must reach imported stories, which have no managed row until
    // something saves them. Publishing/drafting a read-only import is still a no-op.
    if (data.action === "delete" || data.action === "archive" || data.action === "retag") {
      await materializeImportedSlugs(db, slugs);
    }
    switch (data.action) {
      case "publish":
        return { action: data.action, ...(await bulkPublishEditorialArticles(db, slugs)) };
      case "unpublish":
        return { action: data.action, ...(await bulkUnpublishEditorialArticles(db, slugs)) };
      case "archive":
        return { action: data.action, ...(await bulkArchiveEditorialArticles(db, slugs)) };
      case "unarchive":
        return {
          action: data.action,
          ...(await bulkRestoreArchivedEditorialArticles(db, slugs)),
        };
      case "delete":
        return { action: data.action, ...(await bulkDeleteEditorialArticles(db, slugs)) };
      case "restore":
        return {
          action: data.action,
          ...(await bulkRestoreDeletedEditorialArticles(db, slugs)),
        };
      case "retag": {
        if (!data.category) {
          throw new Error("Choose a category before running a bulk category change.");
        }
        const category = {
          id: data.category.id,
          name: data.category.name,
          path: data.category.path,
        };
        return {
          action: data.action,
          category: category.name,
          ...(await bulkRetagEditorialArticles(db, slugs, category)),
        };
      }
      default:
        throw new Error("Unsupported bulk action.");
    }
  });

export { EDITORIAL_CATEGORIES };

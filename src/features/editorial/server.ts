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
  listStudioEditorialArticles,
  mergeCategories,
  readEditorialHomepage,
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

// Saved studio articles take precedence over the imported archive, but the merged feed
// must stay in reverse-chronological order so the hero is always the newest story.
const mergePublishedArticles = (base: EditorialPost[], saved: StudioArticle[]) => {
  const savedBySlug = new Map(saved.map((post) => [post.slug, post]));
  const remaining = base.filter((post) => !savedBySlug.has(post.slug));
  return [
    ...saved.filter((post) => post.status === "published" && !post.archivedAt && !post.deletedAt),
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

// View counts are additive analytics: if the views migration has not been applied yet the
// homepage still renders, it just falls back to zero counts instead of failing the request.
export const getEditorialViewCounts = createServerFn({ method: "GET" }).handler(async () => {
  const db = await getEditorialD1();
  if (!db) return {} as Record<string, number>;
  try {
    return await listEditorialViewCounts(db);
  } catch {
    return {} as Record<string, number>;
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
      if (override.status !== "published" || override.deletedAt) return null;
      return withEditorialImageFallbacks([override])[0] ?? null;
    }
    const base = await getWordPressPosts();
    const post = base.find((item) => item.slug === data.slug);
    return post ? (withEditorialImageFallbacks([post])[0] ?? null) : null;
  });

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
 * The admin archive feed. It intentionally returns EVERY lifecycle state — draft, scheduled,
 * published, archived and trashed — because the studio's archive list is where an admin finds and
 * re-edits what they posted. The previous implementation filtered to draft/scheduled only, which
 * is why an article disappeared from the admin portal the moment it was published.
 *
 * Imported WordPress stories are appended as read-only "legacy" rows so the archive is a complete
 * picture of what the site publishes, and each one can be opened into a managed studio override.
 */
export const getEditorialStudioState = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const db = await getEditorialD1();
  const homepage = db
    ? await readEditorialHomepage(db)
    : { settings: DEFAULT_HOMEPAGE_SETTINGS, ads: DEFAULT_STUDIO_ADS };
  const [savedArticles, categories] = db
    ? await Promise.all([
        listStudioEditorialArticles(db, {
          includeDrafts: true,
          includeArchived: true,
          includeDeleted: true,
          // The archive is paginated in the UI, so it needs the whole set to page through.
          // 2000 is the hard ceiling in listStudioEditorialArticles; beyond that the archive
          // needs server-side paging rather than a bigger limit.
          limit: 2000,
        }),
        listEditorialCategories(db),
      ])
    : [[], []];
  const savedSlugs = new Set(savedArticles.map((article) => article.slug));
  const importedArticles = (await getWordPressPosts())
    .filter((post) => !savedSlugs.has(post.slug))
    .map(toLegacyStudioArticle);
  return {
    ...homepage,
    articles: [...savedArticles, ...importedArticles],
    categories: mergeCategories(categories),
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
  excerpt: z.string().max(600),
  content: z.string().min(1).max(500_000),
  tags: z.array(z.string().max(100)).max(50),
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
      date: new Intl.DateTimeFormat("en-US", {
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
      content: `<p>${data.content.trim().replace(/\n+/g, "</p><p>")}</p>`,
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
  "publish" | "unpublish" | "archive" | "unarchive" | "delete" | "restore" | "retag";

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

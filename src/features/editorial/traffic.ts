import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";

import { getSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Anonymous site traffic.
 *
 * The public site records one visit per page view. Nothing identifying is stored: the visitor
 * column is a SHA-256 digest of the request's coarse client fingerprint salted with the calendar
 * day, so it can count "unique visitors today" but can never track anyone across days, and no IP
 * address, user agent or referrer is ever persisted. See migration 0011.
 */

export type TrafficDayPoint = { day: string; views: number; visitors: number };

export type TrafficOverview = {
  today: { views: number; visitors: number };
  last7Days: { views: number; visitors: number };
  last30Days: { views: number; visitors: number };
  trend: TrafficDayPoint[];
  topPaths: Array<{ path: string; views: number }>;
};

const dayOf = (isoDate: Date): string => isoDate.toISOString().slice(0, 10);

/** Plain persistence path so the D1 integration tests can drive it with fixed days. */
export async function recordTrafficVisit(
  db: D1Database,
  input: { day: string; path: string; visitor: string },
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `insert into editorial_visit_views (day, path, views) values (?1, ?2, 1)
         on conflict(day, path) do update set views = views + 1`,
      )
      .bind(input.day, input.path),
    db
      .prepare(`insert or ignore into editorial_visit_uniques (day, visitor) values (?1, ?2)`)
      .bind(input.day, input.visitor),
  ]);
}

/** Plain aggregation path so the D1 integration tests can pin the reference day. */
export async function readTrafficOverview(
  db: D1Database,
  refDay: string,
): Promise<TrafficOverview> {
  const day = (offset: number) =>
    dayOf(new Date(new Date(`${refDay}T00:00:00.000Z`).getTime() - offset * 86_400_000));

  const [today, last7, last30, trendRows, topRows] = await Promise.all([
    db
      .prepare(
        `select
           (select coalesce(sum(views), 0) from editorial_visit_views where day = ?1) as views,
           (select count(*) from editorial_visit_uniques where day = ?1) as visitors`,
      )
      .bind(day(0))
      .first<{ views: number; visitors: number }>(),
    db
      .prepare(
        `select
           (select coalesce(sum(views), 0) from editorial_visit_views where day >= ?1) as views,
           (select count(*) from editorial_visit_uniques where day >= ?1) as visitors`,
      )
      .bind(day(6))
      .first<{ views: number; visitors: number }>(),
    db
      .prepare(
        `select
           (select coalesce(sum(views), 0) from editorial_visit_views where day >= ?1) as views,
           (select count(*) from editorial_visit_uniques where day >= ?1) as visitors`,
      )
      .bind(day(29))
      .first<{ views: number; visitors: number }>(),
    db
      .prepare(
        `select v.day as day,
                coalesce(v.views, 0) as views,
                (select count(*) from editorial_visit_uniques u where u.day = v.day) as visitors
           from (select distinct day from editorial_visit_views where day >= ?1
                 union select distinct day from editorial_visit_uniques where day >= ?1) d
           left join (select day, sum(views) as views from editorial_visit_views where day >= ?1 group by day) v
             on v.day = d.day
          order by d.day asc`,
      )
      .bind(day(13))
      .all<{ day: string; views: number; visitors: number }>(),
    db
      .prepare(
        `select path, sum(views) as views
           from editorial_visit_views
          where day >= ?1
          group by path
          order by views desc
          limit 8`,
      )
      .bind(day(6))
      .all<{ path: string; views: number }>(),
  ]);

  return {
    today: { views: Number(today?.views ?? 0), visitors: Number(today?.visitors ?? 0) },
    last7Days: { views: Number(last7?.views ?? 0), visitors: Number(last7?.visitors ?? 0) },
    last30Days: { views: Number(last30?.views ?? 0), visitors: Number(last30?.visitors ?? 0) },
    trend: trendRows.results.map((row) => ({
      day: row.day,
      views: Number(row.views),
      visitors: Number(row.visitors),
    })),
    topPaths: topRows.results.map((row) => ({ path: row.path, views: Number(row.views) })),
  };
}

/**
 * The daily salt keeps a stored visitor hash meaningful only for the day it was recorded. A
 * deployment can set NAIRALEAP_TRAFFIC_SALT to strengthen it; the default keeps the hash stable
 * across worker isolates so multi-instance deployments still count uniques correctly.
 */
const TRAFFIC_SALT = "nairaleap-traffic-v1";

const visitorHash = async (day: string): Promise<string> => {
  const cloudflareEnv = (globalThis as typeof globalThis & { __env__?: Record<string, string> })
    .__env__;
  const salt = cloudflareEnv?.NAIRALEAP_TRAFFIC_SALT?.trim() || TRAFFIC_SALT;
  const headers = getRequestHeaders();
  // Coarse, best-effort client fingerprint: forwarded address (or the socket peer) and the user
  // agent. Only the digest is ever stored — never these values themselves.
  const address =
    headers.get("cf-connecting-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  const agent = headers.get("user-agent") ?? "unknown";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${day}:${address}:${agent}`),
  );
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const recordVisitInput = z.object({
  path: z.string().max(300).regex(/^\//, { message: "A visit path must be site-relative." }),
});

/** Public visit recorder: called once per public page view from the root route. */
export const recordEditorialVisit = createServerFn({ method: "POST" })
  .validator((input: unknown) => recordVisitInput.parse(input))
  .handler(async ({ data }) => {
    const cloudflareEnv = (
      globalThis as typeof globalThis & { __env__?: { NAIRALEAP_DB?: D1Database } }
    ).__env__;
    const db = cloudflareEnv?.NAIRALEAP_DB ?? null;
    if (!db) return { recorded: false };
    try {
      const day = dayOf(new Date());
      await recordTrafficVisit(db, {
        day,
        path: data.path,
        visitor: await visitorHash(day),
      });
      return { recorded: true };
    } catch {
      // Traffic recording must never break a page view.
      return { recorded: false };
    }
  });

async function requireAdmin() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.app_metadata?.role !== "admin") {
    throw new Error("You must be an admin to read traffic statistics.");
  }
  return data.user;
}

/** Admin-only traffic dashboard data. Additive: an unconfigured store reports zeros. */
export const getAdminTrafficOverview = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const cloudflareEnv = (
    globalThis as typeof globalThis & { __env__?: { NAIRALEAP_DB?: D1Database } }
  ).__env__;
  const db = cloudflareEnv?.NAIRALEAP_DB ?? null;
  if (!db) {
    return {
      today: { views: 0, visitors: 0 },
      last7Days: { views: 0, visitors: 0 },
      last30Days: { views: 0, visitors: 0 },
      trend: [],
      topPaths: [],
    } satisfies TrafficOverview;
  }
  try {
    return await readTrafficOverview(db, dayOf(new Date()));
  } catch {
    // A missing or un-migrated traffic store must not break the dashboard.
    return {
      today: { views: 0, visitors: 0 },
      last7Days: { views: 0, visitors: 0 },
      last30Days: { views: 0, visitors: 0 },
      trend: [],
      topPaths: [],
    } satisfies TrafficOverview;
  }
});

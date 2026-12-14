/**
 * Editorial Intelligence foundation schema tests (migration 0009).
 *
 * These tests apply every migration in cloudflare/migrations to a fresh SQLite database in a
 * temporary directory per run and exercise the real constraints the foundation relies on:
 * source registry approval gating, deduplication uniqueness, verification review states,
 * revision uniqueness, and publication-outbox idempotency. They are pure schema tests: no
 * fetching, publishing, or distribution consumer exists.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";

let database: DatabaseSync | null = null;
let db: D1Database | null = null;
let persistDir: string | null = null;

function createD1Adapter(target: DatabaseSync): D1Database {
  const runBound = (sql: string, values: unknown[]) => {
    const info = target.prepare(sql).run(...(values as never[]));
    return { meta: { changes: Number(info.changes) } };
  };
  return {
    prepare: (sql: string) => {
      const values: unknown[] = [];
      const make = (bound: unknown[]) => ({
        run: () => Promise.resolve(runBound(sql, bound)),
        first: <T>() =>
          Promise.resolve(
            (target.prepare(sql).get(...(bound as never[])) as T | undefined) ?? null,
          ),
        all: async <T>() => ({
          results: target.prepare(sql).all(...(bound as never[])) as T[],
        }),
      });
      return {
        ...make(values),
        bind: (...bound: unknown[]) => ({ ...make(bound), sql, values: bound }),
        sql,
        values,
      };
    },
    batch: async (statements: D1PreparedStatement[]) => {
      const bound = (statements as unknown as { sql: string; values: unknown[] }[]).map(
        (statement) => ({ sql: statement.sql, values: statement.values }),
      );
      target.exec("begin");
      try {
        const results = bound.map((statement) => runBound(statement.sql, statement.values));
        target.exec("commit");
        return results;
      } catch (caught) {
        target.exec("rollback");
        throw caught;
      }
    },
  } as unknown as D1Database;
}

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inString = false;
  for (const line of sql.split("\n")) {
    let effective = "";
    for (let i = 0; i < line.length; i++) {
      if (!inString && line[i] === "-" && line[i + 1] === "-") break;
      if (line[i] === "'") inString = !inString;
      effective += line[i];
    }
    current += effective + "\n";
    if (!inString && effective.trimEnd().endsWith(";")) {
      const statement = current.trim();
      if (statement.length > 1) statements.push(statement);
      current = "";
    }
  }
  const trailing = current.trim();
  if (trailing.length > 1) statements.push(trailing);
  return statements;
}

beforeAll(() => {
  persistDir = mkdtempSafe();
  database = new DatabaseSync(join(persistDir, "nairaleap-data.sqlite"));
  db = createD1Adapter(database);
  const migrationsDir = join(import.meta.dir, "..", "cloudflare", "migrations");
  for (const file of readdirSync(migrationsDir).sort()) {
    if (!file.endsWith(".sql")) continue;
    const sql = readFileSync(join(migrationsDir, file), "utf8");
    for (const statement of splitSqlStatements(sql)) {
      try {
        db.prepare(statement).run();
      } catch (caught) {
        throw new Error(`Migration ${file} failed: ${(caught as Error).message.slice(0, 500)}`);
      }
    }
  }
});

function mkdtempSafe(): string {
  const dir = join(tmpdir(), `nairaleap-editorial-auto-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

afterAll(() => {
  database?.close();
  if (persistDir) rmSync(persistDir, { recursive: true, force: true });
});

/** Asserts the statement is rejected by the schema; an accepted statement fails the test. */
const expectReject = async (sql: string, ...values: unknown[]) => {
  try {
    await db!
      .prepare(sql)
      .bind(...values)
      .run();
  } catch {
    return;
  }
  throw new Error(`expected rejection, but the statement succeeded: ${sql.slice(0, 120)}`);
};

describe("editorial automation foundation schema (isolated local D1)", () => {
  test("a source cannot become active without an approver and a usage policy", async () => {
    await db!
      .prepare(
        `insert into news_sources (id, name, origin_url, fetch_method, reliability, usage_policy,
           approved_by, created_at, updated_at)
         values ('src-ok', 'Example Wire', 'https://example.test/rss', 'rss', 'established',
           'robots.txt allows RSS syndication with attribution', 'admin-1', '2026-01-01T00:00:00Z',
           '2026-01-01T00:00:00Z')`,
      )
      .run();
    await expectReject(
      `insert into news_sources (id, name, origin_url, fetch_method, reliability, usage_policy,
         state, created_at, updated_at)
       values ('src-bad', 'No Approver', 'https://example.test/2', 'rss', 'unproven', 'policy ok',
         'active', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    );
    await expectReject(
      `insert into news_sources (id, name, origin_url, fetch_method, reliability, usage_policy,
         state, approved_by, created_at, updated_at)
       values ('src-bad2', 'No Policy', 'https://example.test/3', 'rss', 'unproven', '',
         'active', 'admin-1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    );
    await expectReject(
      `insert into news_sources (id, name, origin_url, fetch_method, reliability, usage_policy,
         created_at, updated_at)
       values ('src-bad3', 'Bad Method', 'https://example.test/4', 'ftp', 'unproven', 'policy',
         '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    );
  });

  test("discovery deduplication: the same canonical URL can never re-enter", async () => {
    const insert = `insert into news_candidates
      (id, source_id, canonical_url, canonical_url_hash, title, discovered_at, created_at,
       updated_at)
      values (?, 'src-ok', ?, ?, 'Example headline', '2026-01-02T00:00:00Z',
        '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z')`;
    await db!.prepare(insert).bind("cand-1", "https://example.test/story", "hash-1").run();
    await expectReject(insert, "cand-2", "https://example.test/story", "hash-1");
  });

  test("verification decisions enforce review states and bounded confidence", async () => {
    await db!
      .prepare(
        `insert into verification_decisions
           (id, candidate_id, decision, explanation, confidence_value, created_at)
         values ('vd-1', 'cand-1', 'REVIEW_REQUIRED', 'Single-source claim.', 0.4,
           '2026-01-02T01:00:00Z')`,
      )
      .run();
    await expectReject(
      `insert into verification_decisions (id, candidate_id, decision, explanation, created_at)
       values ('vd-2', 'cand-1', 'QUALIFIED', 'duplicate candidate', '2026-01-02T01:00:00Z')`,
    );
    await expectReject(
      `insert into verification_decisions (id, candidate_id, decision, explanation,
         confidence_value, created_at)
       values ('vd-3', 'cand-1', 'REJECTED', 'unbounded confidence', 1.5,
         '2026-01-02T01:00:00Z')`,
    );
  });

  test("revisions are unique per article and never numbered below one", async () => {
    await expectReject(
      `insert into editorial_revisions
         (id, article_slug, revision_number, author_kind, author_id, payload, created_at)
       values ('rev-0', 'some-article', 0, 'admin', 'admin-1', '{}', '2026-01-02T02:00:00Z')`,
    );
    const insert = `insert into editorial_revisions
      (id, article_slug, revision_number, author_kind, author_id, payload, created_at)
      values (?, 'some-article', 1, 'admin', 'admin-1', '{}', '2026-01-02T02:00:00Z')`;
    await db!.prepare(insert).bind("rev-1").run();
    await expectReject(insert, "rev-1-dup");
  });

  test("source attribution links are unique per article and URL", async () => {
    const insert = `insert into article_source_links
      (id, article_slug, source_url, source_name, relationship, created_at)
      values (?, 'some-article', 'https://example.test/story', 'Example Wire', 'reported_by',
        '2026-01-02T03:00:00Z')`;
    await db!.prepare(insert).bind("link-1").run();
    await expectReject(insert, "link-2");
  });

  test("media assets carry enforceable rights states and one licence record each", async () => {
    await db!
      .prepare(
        `insert into media_assets (id, storage_key, kind, rights_state, created_at, updated_at)
         values ('asset-1', 'assets/hero-1.webp', 'featured', 'held_for_review',
           '2026-01-02T04:00:00Z', '2026-01-02T04:00:00Z')`,
      )
      .run();
    await expectReject(`update media_assets set rights_state = 'stolen' where id = 'asset-1'`);
    const licence = `insert into asset_licence_records
      (id, asset_id, licence_kind, licence_ref, attribution, verified_by, verified_at, created_at)
      values (?, 'asset-1', 'cc_by', 'https://example.test/licence', 'Example Photographer',
        'admin-1', '2026-01-02T04:05:00Z', '2026-01-02T04:05:00Z')`;
    await db!.prepare(licence).bind("lic-1").run();
    await expectReject(licence, "lic-2");
  });

  test("publication outbox is idempotent per article revision", async () => {
    const insert = `insert into article_published_outbox
      (event_id, article_slug, revision, public_url, published_at, created_at)
      values ('pub:some-article:1', 'some-article', 1, 'https://nairaleap.test/editorial/some-article',
        '2026-01-02T05:00:00Z', '2026-01-02T05:00:00Z')
      on conflict do nothing`;
    await db!.prepare(insert).run();
    await db!.prepare(insert).run();
    const row = await db!
      .prepare(
        `select count(*) as n from article_published_outbox where article_slug = 'some-article'`,
      )
      .first<{ n: number }>();
    expect(row!.n).toBe(1);
    await expectReject(
      `insert into article_published_outbox
         (event_id, article_slug, revision, public_url, published_at, created_at)
       values ('pub:some-article:1-again', 'some-article', 1,
         'https://nairaleap.test/editorial/some-article', '2026-01-02T05:00:00Z',
         '2026-01-02T05:00:00Z')`,
    );
  });
});

// Anonymous site-traffic D1 integration tests. Every run applies the repository migrations to a
// fresh isolated local SQLite database (never a remote or shared database) and exercises the real
// recording and aggregation SQL against a real engine.
//
// Covered requirements:
//   - each page view increments the (day, path) view counter
//   - the same visitor on the same day counts once as a unique visitor
//   - the same visitor on a later day counts again (the hash rotates daily)
//   - the admin overview aggregates views/uniques across today, 7 and 30 days
//   - the 14-day trend and top-paths lists reflect the recorded rows
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { readTrafficOverview, recordTrafficVisit } from "../src/features/editorial/traffic";

let persistDir: string;
let database: DatabaseSync | null = null;
let db: D1Database;

/**
 * A minimal D1-compatible adapter over the built-in SQLite engine. D1 is SQLite, so primary-key
 * upserts, insert-or-ignore and batch semantics behave exactly as they do in production.
 */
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

/** Splits a migration file into statements, respecting single-quoted strings and `--` comments. */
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
  persistDir = mkdtempSync(join(tmpdir(), "nairaleap-editorial-traffic-d1-"));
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

afterAll(() => {
  database?.close();
  if (persistDir) rmSync(persistDir, { recursive: true, force: true });
});

const visit = (day: string, path: string, visitor: string) =>
  recordTrafficVisit(db, { day, path, visitor });

describe("site traffic recording", () => {
  test("every page view counts, and a returning same-day visitor stays one unique visitor", async () => {
    await visit("2026-12-18", "/", "visitor-a");
    await visit("2026-12-18", "/", "visitor-a");
    await visit("2026-12-18", "/", "visitor-a");

    const overview = await readTrafficOverview(db, "2026-12-18");
    expect(overview.today.views).toBe(3);
    expect(overview.today.visitors).toBe(1);
  });

  test("different visitors on the same day each count as unique", async () => {
    await visit("2026-12-18", "/articles/some-story", "visitor-b");
    await visit("2026-12-18", "/articles/some-story", "visitor-c");

    const overview = await readTrafficOverview(db, "2026-12-18");
    expect(overview.today.visitors).toBe(3);
  });

  test("the same visitor on a later day counts again", async () => {
    await visit("2026-12-19", "/", "visitor-a");
    const overview = await readTrafficOverview(db, "2026-12-19");
    expect(overview.today.views).toBe(1);
    expect(overview.today.visitors).toBe(1);
  });

  test("the overview aggregates the 7 and 30 day windows", async () => {
    await visit("2026-11-20", "/archive", "visitor-old");
    await visit("2026-12-14", "/", "visitor-d");

    // Windows from the reference day: 7 days covers 12-13..12-19 (the 12-14 and 12-18/19 rows),
    // 30 days also reaches back to the 11-20 row.
    const overview = await readTrafficOverview(db, "2026-12-19");
    expect(overview.last7Days.views).toBe(7);
    expect(overview.last7Days.visitors).toBe(5);
    expect(overview.last30Days.views).toBe(8);
    expect(overview.last30Days.visitors).toBe(6);
  });

  test("the trend lists each recorded day and the top paths rank by views", async () => {
    const overview = await readTrafficOverview(db, "2026-12-19");
    const days = overview.trend.map((point) => point.day);
    expect(days).toContain("2026-12-18");
    expect(days).toContain("2026-12-19");

    const home = overview.topPaths.find((entry) => entry.path === "/");
    expect(home?.views).toBe(5);
    expect(overview.topPaths[0].views).toBeGreaterThanOrEqual(home?.views ?? 0);
  });
});

// Admin notification centre D1 integration tests. Every run applies the repository migrations to a
// fresh isolated local SQLite database (never a remote or shared database) and exercises the real
// notification persistence helpers against a real SQL engine.
//
// Covered requirements:
//   - a persisted submission records exactly one notification
//   - duplicate/replayed persistence never creates a duplicate notification
//   - read/unread state persists, including mark-all-as-read
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createAdminNotification } from "../src/features/admin-notifications/server";

let persistDir: string;
let database: DatabaseSync | null = null;
let db: D1Database;

/**
 * A minimal D1-compatible adapter over the built-in SQLite engine. D1 is SQLite, so table shapes,
 * CHECK/NOT NULL constraints, unique indexes, and insert-or-ignore behave exactly as they do in
 * production.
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
  persistDir = mkdtempSync(join(tmpdir(), "nairaleap-admin-notifications-d1-"));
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

describe("admin notification persistence", () => {
  test("a persisted submission records exactly one notification", async () => {
    const created = await createAdminNotification(db, {
      source: "writer_application",
      submissionId: "app-1",
      title: "New writer application",
      description: "A new Call for Writers application is awaiting editorial review.",
      link: "writers:app-1",
    });
    expect(created).toBe(true);

    const rows = await db
      .prepare(`select * from admin_notifications where submission_id = 'app-1'`)
      .all<{ id: string; source: string; read_at: null; created_at: string }>();
    expect(rows.results.length).toBe(1);
    expect(rows.results[0].source).toBe("writer_application");
    expect(rows.results[0].read_at).toBeNull();
  });

  test("replaying the same submission does not create a duplicate notification", async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const created = await createAdminNotification(db, {
        source: "service_request",
        submissionId: "req-1",
        title: "New service request",
        description: "A customer submitted a agriculture service request.",
        link: "requests",
      });
      expect(created).toBe(attempt === 0);
    }

    const rows = await db
      .prepare(`select * from admin_notifications where submission_id = 'req-1'`)
      .all();
    expect(rows.results.length).toBe(1);
  });

  test("different submissions on the same source each get their own notification", async () => {
    await createAdminNotification(db, {
      source: "service_request",
      submissionId: "req-2",
      title: "New service request",
      link: "requests",
    });
    const rows = await db
      .prepare(`select * from admin_notifications where source = 'service_request'`)
      .all();
    expect(rows.results.length).toBe(2);
  });

  test("read state persists per notification", async () => {
    const rows = await db
      .prepare(`select id from admin_notifications where submission_id = 'req-1'`)
      .all<{ id: string }>();
    const id = rows.results[0].id;

    await db
      .prepare(`update admin_notifications set read_at = ?1 where id = ?2 and read_at is null`)
      .bind("2026-12-18T00:00:00.000Z", id)
      .run();

    const row = (await db
      .prepare(`select read_at from admin_notifications where id = ?1`)
      .bind(id)
      .first<{ read_at: string | null }>()) as { read_at: string | null } | null;
    expect(row?.read_at).toBe("2026-12-18T00:00:00.000Z");

    // The guarded update only touches unread rows, so marking twice stays idempotent.
    const second = await db
      .prepare(`update admin_notifications set read_at = ?1 where id = ?2 and read_at is null`)
      .bind("2026-12-18T01:00:00.000Z", id)
      .run();
    expect(second.meta.changes).toBe(0);
  });

  test("mark-all-as-read persists across every unread notification", async () => {
    await db
      .prepare(`update admin_notifications set read_at = ?1 where read_at is null`)
      .bind("2026-12-18T02:00:00.000Z")
      .run();
    const unread = await db
      .prepare(`select count(*) as unread from admin_notifications where read_at is null`)
      .first<{ unread: number }>();
    expect(Number(unread?.unread ?? 0)).toBe(0);
  });
});

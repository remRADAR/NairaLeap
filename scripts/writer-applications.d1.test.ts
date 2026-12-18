// Call for Writers D1 integration tests. Every run applies the repository migrations to a fresh
// isolated local SQLite database (never a remote or shared database) and exercises the real
// submission persistence path against a real SQL engine.
//
// Covered requirements:
//   - a valid application persists once and is idempotent by submission key
//   - a duplicate/replayed submission returns the stored application without a second row
//   - a persisted application records exactly one administrator notification, without any
//     applicant content in the notification text
//   - status changes are audited in the append-only event trail
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createAdminNotification } from "../src/features/admin-notifications/server";
import {
  changeWriterApplicationStatus,
  listWriterApplicationRows,
  persistWriterApplication,
  readWriterApplicationRecord,
} from "../src/features/writer-applications/server";

let persistDir: string;
let database: DatabaseSync | null = null;
let db: D1Database;

/**
 * A minimal D1-compatible adapter over the built-in SQLite engine. D1 is SQLite, so table shapes,
 * CHECK/NOT NULL constraints, unique indexes, batches and insert behaviour match production.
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
  persistDir = mkdtempSync(join(tmpdir(), "nairaleap-writer-applications-d1-"));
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

const validApplication = {
  fullName: "Test Applicant",
  email: "applicant@example.com",
  phone: "08012345678",
  location: "Lagos, Nigeria",
  idType: "National Identity Number (NIN)" as const,
  idNumber: "12345678901",
  expertise: "Business and technology reporting",
  portfolio: "",
  pitch: "A proposed investigation into transport safety policy enforcement in Lagos.",
  consent: true as const,
  idempotencyKey: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
};

describe("writer application persistence", () => {
  test("a valid application persists once with a confirmed record", async () => {
    const result = await persistWriterApplication(db, validApplication);
    expect(result.alreadySubmitted).toBe(false);
    expect(result.application.status).toBe("new");
    expect(result.application.consent).toBe(true);

    const rows = await db.prepare(`select * from writer_applications`).all();
    expect(rows.results.length).toBe(1);
  });

  test("a replayed submission returns the stored application without a second row", async () => {
    const replay = await persistWriterApplication(db, validApplication);
    expect(replay.alreadySubmitted).toBe(true);
    expect(replay.application.id).toBeDefined();

    const rows = await db.prepare(`select * from writer_applications`).all();
    expect(rows.results.length).toBe(1);
  });

  test("a persisted application creates exactly one notification with no applicant content", async () => {
    const rows = await db
      .prepare(`select title, description, link from admin_notifications`)
      .all<{ title: string; description: string; link: string }>();
    expect(rows.results.length).toBe(1);
    expect(rows.results[0].title).toBe("New writer application");
    expect(rows.results[0].link).toContain("writers:");
    const text = `${rows.results[0].title} ${rows.results[0].description}`.toLowerCase();
    expect(text).not.toContain(validApplication.email.toLowerCase());
    expect(text).not.toContain(validApplication.idNumber);
    expect(text).not.toContain(validApplication.fullName.toLowerCase());
  });

  test("the queue list never exposes identity document details", async () => {
    const page = await listWriterApplicationRows(db, {
      status: "all",
      page: 1,
      pageSize: 20,
    });
    expect(page.total).toBe(1);
    expect(page.applications[0].fullName).toBe(validApplication.fullName);
    const serialized = JSON.stringify(page.applications);
    expect(serialized).not.toContain("idNumber");
    expect(serialized).not.toContain(validApplication.idNumber);
    expect(serialized).not.toContain("idType");
  });

  test("only the opened record exposes identity details, and only through the detail path", async () => {
    const page = await listWriterApplicationRows(db, { status: "all", page: 1, pageSize: 20 });
    const record = await readWriterApplicationRecord(db, page.applications[0].id);
    expect(record).not.toBeNull();
    expect(record?.application.idType).toBe(validApplication.idType);
    expect(record?.application.idNumber).toBe(validApplication.idNumber);
  });

  test("status changes are audited with actor, transition and note", async () => {
    const page = await listWriterApplicationRows(db, { status: "all", page: 1, pageSize: 20 });
    const applicationId = page.applications[0].id;

    const first = await changeWriterApplicationStatus(db, {
      applicationId,
      status: "shortlisted",
      actor: "admin@nairaleap.com",
      note: "Strong portfolio",
    });
    expect(first.application.status).toBe("shortlisted");

    const record = await readWriterApplicationRecord(db, applicationId);
    expect(record?.events.length).toBe(1);
    expect(record?.events[0].action).toBe("status_change");
    expect(record?.events[0].fromStatus).toBe("new");
    expect(record?.events[0].toStatus).toBe("shortlisted");
    expect(record?.events[0].actor).toBe("admin@nairaleap.com");
    expect(record?.events[0].note).toBe("Strong portfolio");
  });

  test("a no-op status change records nothing new", async () => {
    const page = await listWriterApplicationRows(db, { status: "all", page: 1, pageSize: 20 });
    const applicationId = page.applications[0].id;

    await changeWriterApplicationStatus(db, {
      applicationId,
      status: "shortlisted",
      actor: "admin@nairaleap.com",
      note: "",
    });

    const record = await readWriterApplicationRecord(db, applicationId);
    expect(record?.events.length).toBe(1);
  });

  test("an unknown application cannot be reviewed", async () => {
    await expect(
      changeWriterApplicationStatus(db, {
        applicationId: "does-not-exist",
        status: "accepted",
        actor: "admin@nairaleap.com",
        note: "",
      }),
    ).rejects.toThrow("This application could not be found.");
  });

  test("notification creation is idempotent for the same submission", async () => {
    const page = await listWriterApplicationRows(db, { status: "all", page: 1, pageSize: 20 });
    const applicationId = page.applications[0].id;

    const first = await createAdminNotification(db, {
      source: "writer_application",
      submissionId: applicationId,
      title: "New writer application",
      link: `writers:${applicationId}`,
    });
    expect(first).toBe(false);
    const rows = await db
      .prepare(`select count(*) as total from admin_notifications`)
      .first<{ total: number }>();
    expect(Number(rows?.total ?? 0)).toBe(1);
  });
});

// Phase B governance integration tests. Every run applies the repository migrations to a fresh
// isolated local D1 database (never a remote or shared database) and exercises the real D1
// helpers from src/features/agent-operations/d1.ts against a real SQLite engine.
//
// Covered findings from the independent Phase B security audit:
//   FB-01 atomic configuration/stop mutation + audit record (fault injection)
//   FB-02 concurrent-update conflict protection (optimistic concurrency)
//   FB-03 emergency stop fails closed (missing row, failing database)
//   FB-07 idempotent audit and execution appends (replay safety)
//   FB-08 emergency-stop actor metadata lifecycle
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  appendAgentAudit,
  appendAgentExecution,
  getAgentConfiguration,
  listAgentConfigurations,
  readEmergencyStop,
  setEmergencyStopAndAudit,
  updateAgentConfigurationAndAudit,
} from "../src/features/agent-operations/d1";
import { canStartAgent } from "../src/features/agent-operations/policy";

let persistDir: string;
let database: DatabaseSync | null = null;
let db: D1Database;

/**
 * A minimal D1-compatible adapter over the built-in SQLite engine. D1 is SQLite, so table
 * shapes, CHECK/NOT NULL constraints, unique indexes, upserts, and transactional batches behave
 * exactly as they do in production; the tests exercise the real SQL in `d1.ts` against a
 * database file that is created fresh in a temporary directory per run and deleted afterwards.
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
  persistDir = mkdtempSync(join(tmpdir(), "nairaleap-agent-ops-d1-"));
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

const baseConfigurationInput = {
  agent_id: "A_scout" as const,
  enabled: 1,
  paused: 0,
  shadow_mode: 1,
  schedule_cron: "*/30 * * * *",
  rate_profile: '{"maxItemsPerRun":50}',
  updated_by: "admin-1",
  expected_updated_at: "",
};

describe("phase b governance persistence (isolated local D1)", () => {
  test("seeds five agents, all disabled, all in shadow mode, stop inactive", async () => {
    const configurations = await listAgentConfigurations(db);
    expect(configurations).toHaveLength(5);
    for (const configuration of configurations) {
      expect(configuration.enabled).toBe(0);
      expect(configuration.shadow_mode).toBe(1);
    }
    const stop = await readEmergencyStop(db);
    expect(stop.active).toBe(false);
  });

  test("FB-02: a stale expected_updated_at is rejected with a conflict and no overwrite", async () => {
    const before = await getAgentConfiguration(db, "A_scout");
    expect(before).not.toBeNull();

    const updated = await updateAgentConfigurationAndAudit(db, {
      ...baseConfigurationInput,
      expected_updated_at: before!.updated_at,
      idempotencyKey: `test:fb02:first:${before!.updated_at}`,
      audit: {
        actor_id: "admin-1",
        event_type: "agent.configuration_updated",
        subject_type: "agent",
        subject_id: "A_scout",
        detail: "{}",
      },
    });
    expect(updated.updated_by).toBe("admin-1");

    // A second administrator still holding the pre-update timestamp must be rejected.
    let conflict: unknown = null;
    try {
      await updateAgentConfigurationAndAudit(db, {
        ...baseConfigurationInput,
        enabled: 0,
        updated_by: "admin-2",
        expected_updated_at: before!.updated_at,
        idempotencyKey: `test:fb02:stale:${before!.updated_at}`,
        audit: {
          actor_id: "admin-2",
          event_type: "agent.configuration_updated",
          subject_type: "agent",
          subject_id: "A_scout",
          detail: "{}",
        },
      });
    } catch (caught) {
      conflict = caught;
    }
    expect((conflict as Error | null)?.message).toContain("AGENT_CONFIGURATION_CONFLICT");

    const after = await getAgentConfiguration(db, "A_scout");
    expect(after!.enabled).toBe(1);
    expect(after!.updated_by).toBe("admin-1");
  });

  test("FB-01: a failing audit insert rolls the configuration change back", async () => {
    const before = await getAgentConfiguration(db, "A_scout");

    // actor_id is NOT NULL on agent_audit_log, so this audit insert fails mid-batch; the
    // configuration update in the same batch must roll back with it.
    let failed = false;
    try {
      await updateAgentConfigurationAndAudit(db, {
        ...baseConfigurationInput,
        schedule_cron: "*/5 * * * *",
        updated_by: "admin-9",
        expected_updated_at: before!.updated_at,
        idempotencyKey: `test:fb01:${before!.updated_at}`,
        audit: {
          actor_id: null as unknown as string,
          event_type: "agent.configuration_updated",
          subject_type: "agent",
          subject_id: "A_scout",
          detail: "{}",
        },
      });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);

    const after = await getAgentConfiguration(db, "A_scout");
    expect(after!.schedule_cron).toBe(before!.schedule_cron);
    expect(after!.updated_by).toBe(before!.updated_by);
    expect(after!.updated_at).toBe(before!.updated_at);
  });

  test("FB-01: an emergency stop change and its audit record are one atomic pair", async () => {
    const stop = await setEmergencyStopAndAudit(db, {
      active: true,
      actorId: "admin-1",
      reason: "integration test activation",
      idempotencyKey: "test:fb01:stop-on",
    });
    expect(stop.active).toBe(true);
    const audits = await db
      .prepare(
        `select count(*) as n from agent_audit_log where idempotency_key = 'test:fb01:stop-on'`,
      )
      .first<{ n: number }>();
    expect(audits!.n).toBe(1);
  });

  test("FB-03: a missing emergency-stop row reads as active and blocks every agent", async () => {
    await db.prepare(`delete from governance_emergency_stop where id = 'global'`).run();
    const stop = await readEmergencyStop(db);
    expect(stop.active).toBe(true);
    expect(canStartAgent({ enabled: 1, paused: 0 }, stop.active)).toEqual({
      allowed: false,
      reason: "EMERGENCY_STOP",
    });
  });

  test("FB-03: a failing governance read propagates instead of reporting the stop inactive", async () => {
    const failingDb = {
      prepare: () => {
        throw new Error("D1 unavailable");
      },
    } as unknown as D1Database;
    let failed = false;
    try {
      await readEmergencyStop(failingDb);
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  });

  test("FB-07: replaying an audit append with the same idempotency key stores one row", async () => {
    const entry = {
      actor_id: "admin-1",
      event_type: "agent.configuration_updated",
      subject_type: "agent",
      subject_id: "A_scout",
      detail: '{"replay":true}',
      idempotency_key: "test:fb07:audit",
    };
    await appendAgentAudit(db, entry);
    await appendAgentAudit(db, entry);
    const row = await db
      .prepare(
        `select count(*) as n from agent_audit_log where idempotency_key = 'test:fb07:audit'`,
      )
      .first<{ n: number }>();
    expect(row!.n).toBe(1);
  });

  test("FB-07: replaying an execution append with the same idempotency key stores one row", async () => {
    const execution = {
      agent_id: "A_scout",
      action: "shadow.observe",
      input_ref: "fixture-1",
      outcome: "skipped" as const,
      error_class: null,
      detail: "{}",
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      idempotency_key: "test:fb07:execution",
    };
    await appendAgentExecution(db, execution);
    await appendAgentExecution(db, execution);
    const row = await db
      .prepare(
        `select count(*) as n from agent_executions where idempotency_key = 'test:fb07:execution'`,
      )
      .first<{ n: number }>();
    expect(row!.n).toBe(1);
  });

  test("FB-08: clearing the stop preserves the activation actor and timestamp", async () => {
    await setEmergencyStopAndAudit(db, {
      active: true,
      actorId: "activator-admin",
      reason: "activate for lifecycle test",
      idempotencyKey: "test:fb08:activate",
    });
    const cleared = await setEmergencyStopAndAudit(db, {
      active: false,
      actorId: "clearer-admin",
      reason: "clear for lifecycle test",
      idempotencyKey: "test:fb08:clear",
    });
    expect(cleared.active).toBe(false);
    expect(cleared.set_by).toBe("activator-admin");
    expect(cleared.set_at).not.toBeNull();
    expect(cleared.cleared_by).toBe("clearer-admin");
    expect(cleared.cleared_at).not.toBeNull();
    expect(cleared.reason).toBe("clear for lifecycle test");

    const activation = await db
      .prepare(`select actor_id from agent_audit_log where idempotency_key = 'test:fb08:activate'`)
      .first<{ actor_id: string }>();
    expect(activation?.actor_id).toBe("activator-admin");
  });
});

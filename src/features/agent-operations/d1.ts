import { getNairaLeapD1 } from "@/lib/nairaleap-d1";
import { redactAuditDetail, type AgentConfiguration, type AgentId } from "./policy";

export type EmergencyStop = {
  active: boolean;
  set_by: string | null;
  set_at: string | null;
  cleared_by: string | null;
  cleared_at: string | null;
  reason: string;
};

export type AgentExecution = {
  id: string;
  agent_id: string;
  action: string;
  input_ref: string;
  outcome: "ok" | "error" | "skipped" | "paused";
  error_class: string | null;
  detail: string;
  started_at: string;
  finished_at: string | null;
  created_at: string;
  idempotency_key: string | null;
};

export type AgentAuditEntry = {
  id: string;
  actor_id: string;
  event_type: string;
  subject_type: string;
  subject_id: string;
  detail: string;
  created_at: string;
  idempotency_key: string | null;
};

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

export async function getAgentOperationsD1() {
  return getNairaLeapD1();
}

const configurationSelect = `agent_id, enabled, paused, schedule_cron, shadow_mode,
  rate_profile, policy_version, updated_by, updated_at`;

export async function listAgentConfigurations(db: D1Database): Promise<AgentConfiguration[]> {
  const result = await db
    .prepare(`select ${configurationSelect} from agent_configurations order by agent_id`)
    .all<AgentConfiguration>();
  return result.results;
}

export async function getAgentConfiguration(
  db: D1Database,
  agentId: AgentId,
): Promise<AgentConfiguration | null> {
  return db
    .prepare(`select ${configurationSelect} from agent_configurations where agent_id = ?1 limit 1`)
    .bind(agentId)
    .first<AgentConfiguration>();
}

type ConfigurationInput = Omit<
  Pick<
    AgentConfiguration,
    "agent_id" | "enabled" | "paused" | "shadow_mode" | "schedule_cron" | "rate_profile"
  >,
  "agent_id"
> & {
  agent_id: AgentId;
  updated_by: string;
  expected_updated_at: string;
};

export async function updateAgentConfiguration(
  db: D1Database,
  input: ConfigurationInput,
): Promise<AgentConfiguration> {
  const updatedAt = now();
  const result = await db
    .prepare(
      `update agent_configurations
    set enabled = ?1, paused = ?2, shadow_mode = ?3, schedule_cron = ?4,
        rate_profile = ?5, updated_by = ?6, updated_at = ?7
    where agent_id = ?8 and updated_at = ?9`,
    )
    .bind(
      input.enabled,
      input.paused,
      input.shadow_mode,
      input.schedule_cron,
      JSON.stringify(redactAuditDetail(JSON.parse(input.rate_profile || "{}"))),
      input.updated_by,
      updatedAt,
      input.agent_id,
      input.expected_updated_at,
    )
    .run();
  if (!result.meta.changes) throw new Error("AGENT_CONFIGURATION_CONFLICT");
  const updated = await getAgentConfiguration(db, input.agent_id);
  if (!updated) throw new Error("Agent configuration was not found after updating it.");
  return updated;
}

export async function readEmergencyStop(db: D1Database): Promise<EmergencyStop> {
  const row = await db
    .prepare(
      `select active, set_by, set_at, cleared_by, cleared_at, reason
    from governance_emergency_stop where id = 'global'`,
    )
    .first<{
      active: number;
      set_by: string | null;
      set_at: string | null;
      cleared_by: string | null;
      cleared_at: string | null;
      reason: string;
    }>();
  if (!row)
    return {
      active: true,
      set_by: null,
      set_at: null,
      cleared_by: null,
      cleared_at: null,
      reason: "Emergency stop state is unavailable.",
    };
  return {
    active: row.active === 1,
    set_by: row.set_by,
    set_at: row.set_at,
    cleared_by: row.cleared_by,
    cleared_at: row.cleared_at,
    reason: row.reason,
  };
}

export async function setEmergencyStop(
  db: D1Database,
  input: { active: boolean; actorId: string; reason: string },
): Promise<EmergencyStop> {
  const changedAt = now();
  const existing = await readEmergencyStop(db);
  await db
    .prepare(
      `insert into governance_emergency_stop
    (id, active, set_by, set_at, cleared_by, cleared_at, reason)
    values ('global', ?1, ?2, ?3, ?4, ?5, ?6)
    on conflict(id) do update set active = excluded.active, set_by = excluded.set_by,
      set_at = excluded.set_at, cleared_by = excluded.cleared_by,
      cleared_at = excluded.cleared_at, reason = excluded.reason`,
    )
    .bind(
      input.active ? 1 : 0,
      input.active ? input.actorId : existing.set_by,
      input.active ? changedAt : existing.set_at,
      input.active ? existing.cleared_by : input.actorId,
      input.active ? existing.cleared_at : changedAt,
      input.reason.trim(),
    )
    .run();
  return readEmergencyStop(db);
}

export async function appendAgentExecution(
  db: D1Database,
  execution: Omit<AgentExecution, "id" | "created_at">,
): Promise<AgentExecution> {
  const row: AgentExecution = {
    ...execution,
    id: id(),
    detail: JSON.stringify(redactAuditDetail(JSON.parse(execution.detail || "{}"))),
    created_at: now(),
  };
  await db
    .prepare(
      `insert into agent_executions
    (id, agent_id, action, input_ref, outcome, error_class, detail, started_at, finished_at, created_at, idempotency_key)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    on conflict(idempotency_key) do nothing`,
    )
    .bind(
      row.id,
      row.agent_id,
      row.action,
      row.input_ref,
      row.outcome,
      row.error_class,
      row.detail,
      row.started_at,
      row.finished_at,
      row.created_at,
      row.idempotency_key,
    )
    .run();
  return row;
}

export async function appendAgentAudit(
  db: D1Database,
  entry: Omit<AgentAuditEntry, "id" | "created_at">,
): Promise<AgentAuditEntry> {
  const row: AgentAuditEntry = {
    ...entry,
    id: id(),
    detail: JSON.stringify(redactAuditDetail(JSON.parse(entry.detail || "{}"))),
    created_at: now(),
  };
  await db
    .prepare(
      `insert into agent_audit_log
    (id, actor_id, event_type, subject_type, subject_id, detail, created_at, idempotency_key)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    on conflict(idempotency_key) do nothing`,
    )
    .bind(
      row.id,
      row.actor_id,
      row.event_type,
      row.subject_type,
      row.subject_id,
      row.detail,
      row.created_at,
      row.idempotency_key,
    )
    .run();
  return row;
}

export async function listRecentAgentExecutions(
  db: D1Database,
  limit = 100,
): Promise<AgentExecution[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 20, 1), 100);
  return (
    await db
      .prepare(
        `select id, agent_id, action, input_ref, outcome, error_class, detail, started_at, finished_at, created_at, idempotency_key from agent_executions order by created_at desc limit ?1`,
      )
      .bind(safeLimit)
      .all<AgentExecution>()
  ).results;
}

export async function listRecentAgentAudits(
  db: D1Database,
  limit = 100,
): Promise<AgentAuditEntry[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 20, 1), 100);
  return (
    await db
      .prepare(
        `select id, actor_id, event_type, subject_type, subject_id, detail, created_at, idempotency_key from agent_audit_log order by created_at desc limit ?1`,
      )
      .bind(safeLimit)
      .all<AgentAuditEntry>()
  ).results;
}

export async function updateAgentConfigurationAndAudit(
  db: D1Database,
  input: ConfigurationInput & {
    audit: Omit<AgentAuditEntry, "id" | "created_at" | "idempotency_key">;
    idempotencyKey: string;
  },
): Promise<AgentConfiguration> {
  const updatedAt = now();
  const auditId = id();
  const detail = JSON.stringify(redactAuditDetail(JSON.parse(input.audit.detail || "{}")));
  const update = db
    .prepare(
      `update agent_configurations set enabled = ?1, paused = ?2, shadow_mode = ?3, schedule_cron = ?4, rate_profile = ?5, updated_by = ?6, updated_at = ?7 where agent_id = ?8 and updated_at = ?9`,
    )
    .bind(
      input.enabled,
      input.paused,
      input.shadow_mode,
      input.schedule_cron,
      JSON.stringify(redactAuditDetail(JSON.parse(input.rate_profile || "{}"))),
      input.updated_by,
      updatedAt,
      input.agent_id,
      input.expected_updated_at,
    );
  const audit = db
    .prepare(
      `insert into agent_audit_log (id, actor_id, event_type, subject_type, subject_id, detail, created_at, idempotency_key) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) on conflict(idempotency_key) do nothing`,
    )
    .bind(
      auditId,
      input.audit.actor_id,
      input.audit.event_type,
      input.audit.subject_type,
      input.audit.subject_id,
      detail,
      updatedAt,
      input.idempotencyKey,
    );
  const results = await db.batch([update, audit]);
  if (!results[0]?.meta.changes) throw new Error("AGENT_CONFIGURATION_CONFLICT");
  const updated = await getAgentConfiguration(db, input.agent_id);
  if (!updated) throw new Error("Agent configuration was not found after updating it.");
  return updated;
}

export async function setEmergencyStopAndAudit(
  db: D1Database,
  input: { active: boolean; actorId: string; reason: string; idempotencyKey: string },
): Promise<EmergencyStop> {
  const changedAt = now();
  const existing = await readEmergencyStop(db);
  const stop = db
    .prepare(
      `insert into governance_emergency_stop (id, active, set_by, set_at, cleared_by, cleared_at, reason) values ('global', ?1, ?2, ?3, ?4, ?5, ?6) on conflict(id) do update set active = excluded.active, set_by = excluded.set_by, set_at = excluded.set_at, cleared_by = excluded.cleared_by, cleared_at = excluded.cleared_at, reason = excluded.reason`,
    )
    .bind(
      input.active ? 1 : 0,
      input.active ? input.actorId : existing.set_by,
      input.active ? changedAt : existing.set_at,
      input.active ? existing.cleared_by : input.actorId,
      input.active ? existing.cleared_at : changedAt,
      input.reason.trim(),
    );
  const audit = db
    .prepare(
      `insert into agent_audit_log (id, actor_id, event_type, subject_type, subject_id, detail, created_at, idempotency_key) values (?1, ?2, ?3, 'governance', 'global', ?4, ?5, ?6) on conflict(idempotency_key) do nothing`,
    )
    .bind(
      id(),
      input.actorId,
      input.active ? "governance.emergency_stop_activated" : "governance.emergency_stop_cleared",
      JSON.stringify(redactAuditDetail({ reason: input.reason })),
      changedAt,
      input.idempotencyKey,
    );
  await db.batch([stop, audit]);
  return readEmergencyStop(db);
}

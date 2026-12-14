import { getNairaLeapD1 } from "@/lib/nairaleap-d1";
import { redactAuditDetail, type AgentConfiguration, type AgentId } from "./policy";

export type EmergencyStop = {
  active: boolean;
  set_by: string | null;
  set_at: string | null;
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
};

export type AgentAuditEntry = {
  id: string;
  actor_id: string;
  event_type: string;
  subject_type: string;
  subject_id: string;
  detail: string;
  created_at: string;
};

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

export async function getAgentOperationsD1() {
  return getNairaLeapD1();
}

export async function listAgentConfigurations(db: D1Database): Promise<AgentConfiguration[]> {
  const result = await db
    .prepare(
      `select agent_id, enabled, paused, schedule_cron, shadow_mode, rate_profile,
              policy_version, updated_by, updated_at
         from agent_configurations
        order by agent_id`,
    )
    .all<AgentConfiguration>();
  return result.results;
}

export async function getAgentConfiguration(
  db: D1Database,
  agentId: AgentId,
): Promise<AgentConfiguration | null> {
  return db
    .prepare(
      `select agent_id, enabled, paused, schedule_cron, shadow_mode, rate_profile,
              policy_version, updated_by, updated_at
         from agent_configurations
        where agent_id = ?1
        limit 1`,
    )
    .bind(agentId)
    .first<AgentConfiguration>();
}

export async function updateAgentConfiguration(
  db: D1Database,
  input: Omit<
    Pick<
      AgentConfiguration,
      "agent_id" | "enabled" | "paused" | "shadow_mode" | "schedule_cron" | "rate_profile"
    >,
    "agent_id"
  > & {
    agent_id: AgentId;
    updated_by: string;
  },
): Promise<AgentConfiguration> {
  const updatedAt = now();
  await db
    .prepare(
      `update agent_configurations
          set enabled = ?1, paused = ?2, shadow_mode = ?3, schedule_cron = ?4,
              rate_profile = ?5, updated_by = ?6, updated_at = ?7
        where agent_id = ?8`,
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
    )
    .run();
  const updated = await getAgentConfiguration(db, input.agent_id);
  if (!updated) throw new Error("Agent configuration was not found after updating it.");
  return updated;
}

export async function readEmergencyStop(db: D1Database): Promise<EmergencyStop> {
  const row = await db
    .prepare(
      "select active, set_by, set_at, reason from governance_emergency_stop where id = 'global'",
    )
    .first<{ active: number; set_by: string | null; set_at: string | null; reason: string }>();
  return {
    active: row?.active === 1,
    set_by: row?.set_by ?? null,
    set_at: row?.set_at ?? null,
    reason: row?.reason ?? "",
  };
}

export async function setEmergencyStop(
  db: D1Database,
  input: { active: boolean; actorId: string; reason: string },
): Promise<EmergencyStop> {
  const setAt = input.active ? now() : null;
  await db
    .prepare(
      `insert into governance_emergency_stop (id, active, set_by, set_at, reason)
       values ('global', ?1, ?2, ?3, ?4)
       on conflict(id) do update set active = excluded.active,
         set_by = excluded.set_by, set_at = excluded.set_at, reason = excluded.reason`,
    )
    .bind(input.active ? 1 : 0, input.active ? input.actorId : null, setAt, input.reason.trim())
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
       (id, agent_id, action, input_ref, outcome, error_class, detail,
        started_at, finished_at, created_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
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
       (id, actor_id, event_type, subject_type, subject_id, detail, created_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(
      row.id,
      row.actor_id,
      row.event_type,
      row.subject_type,
      row.subject_id,
      row.detail,
      row.created_at,
    )
    .run();
  return row;
}

export async function listRecentAgentExecutions(
  db: D1Database,
  limit = 100,
): Promise<AgentExecution[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 20, 1), 100);
  const result = await db
    .prepare(
      `select id, agent_id, action, input_ref, outcome, error_class, detail,
              started_at, finished_at, created_at
         from agent_executions
        order by created_at desc
        limit ?1`,
    )
    .bind(safeLimit)
    .all<AgentExecution>();
  return result.results;
}

export async function listRecentAgentAudits(
  db: D1Database,
  limit = 100,
): Promise<AgentAuditEntry[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 20, 1), 100);
  const result = await db
    .prepare(
      `select id, actor_id, event_type, subject_type, subject_id, detail, created_at
         from agent_audit_log
        order by created_at desc
        limit ?1`,
    )
    .bind(safeLimit)
    .all<AgentAuditEntry>();
  return result.results;
}

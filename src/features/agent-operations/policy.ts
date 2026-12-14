export const AGENT_IDS = ["A_scout", "B_verify", "C_writer", "D_social", "E_services"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export type AgentOperationalState =
  "IDLE" | "RUNNING" | "PAUSED" | "FAILED" | "AWAITING_REVIEW" | "COMPLETED";

export type AgentConfiguration = {
  agent_id: string;
  enabled: number;
  paused: number;
  schedule_cron: string;
  shadow_mode: number;
  rate_profile: string;
  policy_version: string;
  updated_by: string | null;
  updated_at: string;
};

export type AgentExecutionSummary = {
  outcome: "ok" | "error" | "skipped" | "paused" | null;
  finished_at: string | null;
};

export function getAgentOperationalState(
  configuration: AgentConfiguration,
  latestExecution?: AgentExecutionSummary | null,
): AgentOperationalState {
  if (configuration.paused || !configuration.enabled) return "PAUSED";
  if (!latestExecution) return "IDLE";
  if (!latestExecution.finished_at) return "RUNNING";
  if (latestExecution.outcome === "error") return "FAILED";
  if (latestExecution.outcome === "ok") return "COMPLETED";
  if (latestExecution.outcome === "paused" || latestExecution.outcome === "skipped")
    return "PAUSED";
  return "IDLE";
}

export function canStartAgent(
  configuration: Pick<AgentConfiguration, "enabled" | "paused">,
  emergencyStopActive: boolean,
): { allowed: true } | { allowed: false; reason: "EMERGENCY_STOP" | "DISABLED" | "PAUSED" } {
  if (emergencyStopActive) return { allowed: false, reason: "EMERGENCY_STOP" };
  if (!configuration.enabled) return { allowed: false, reason: "DISABLED" };
  if (configuration.paused) return { allowed: false, reason: "PAUSED" };
  return { allowed: true };
}

const SECRET_KEY =
  /(token|secret|password|authorization|auth|cookie|credential|session|jwt|bearer|api[-_]?key|private[-_]?key)/i;
const SECRET_VALUE = /^(?:bearer\s+|eyJ[A-Za-z0-9_-]{8,}\.?|sk-[A-Za-z0-9_-]{8,}|password\s*[:=])/i;

/** Recursively redact likely credentials before they reach D1, logs, or audit records. */
export function redactAuditDetail(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditDetail);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        SECRET_KEY.test(key) ? "[REDACTED]" : redactAuditDetail(item),
      ]),
    );
  }
  if (typeof value === "string") {
    if (SECRET_VALUE.test(value.trim())) return "[REDACTED]";
    return value.length > 4096 ? `${value.slice(0, 4096)}…` : value;
  }
  return value;
}

const FIVE_FIELD_CRON = /^(?:\S+\s+){4}\S+$/;
const ALLOWED_AT_SCHEDULES = new Set(["@event", "@on-demand"]);

export function isValidAgentSchedule(value: string): boolean {
  const schedule = value.trim();
  return ALLOWED_AT_SCHEDULES.has(schedule) || FIVE_FIELD_CRON.test(schedule);
}

export function parseRateProfile(value: string): Record<string, number> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        ([, item]) => typeof item === "number" && Number.isFinite(item) && item >= 0,
      ),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

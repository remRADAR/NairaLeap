export const AGENT_IDS = ["A_scout", "B_verify", "C_writer", "D_social", "E_services"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export type AgentOperationalState =
  | "IDLE"
  | "RUNNING"
  | "PAUSED"
  | "FAILED"
  | "AWAITING_REVIEW"
  | "COMPLETED";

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
// Credential shapes that can appear anywhere in a free-form string (not just as a value under a
// secret-named key): JWTs, sk- style API keys, bearer schemes with a long token, and
// `key: value` assignments for password/key/secret names. Word boundaries keep benign text
// ("task-12345678", "password policy updated") from matching.
const SECRET_VALUE = new RegExp(
  [
    String.raw`\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)*`, // JWT-shaped tokens
    String.raw`\bsk-[A-Za-z0-9_-]{8,}`, // sk- style API keys
    String.raw`\bbearer\s+[A-Za-z0-9._~+/=-]{16,}`, // Authorization bearer values
    String.raw`\b(?:password|passwd|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*\S+`,
  ].join("|"),
  "i",
);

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

const ALLOWED_AT_SCHEDULES = new Set(["@event", "@on-demand"]);

/**
 * Field bounds for the five-field cron form: minute, hour, day of month, month, day of week.
 * Day of week accepts 0-7 with 0 and 7 both meaning Sunday, matching standard cron.
 */
const CRON_FIELD_BOUNDS: readonly (readonly [number, number])[] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

/**
 * Validates one cron field element (the parts between commas): `*`, a value, a range, or a
 * range with a step. A step on a bare value (`5/2`) is rejected — steps are only meaningful on
 * `*` or a range. Duplicated commas or empty elements are rejected.
 */
function isValidCronElement(element: string, min: number, max: number): boolean {
  const stepSplit = element.split("/");
  if (stepSplit.length > 2) return false;
  const [rangePart, stepPart] = stepSplit;
  let step = 1;
  if (stepPart !== undefined) {
    if (!/^\d+$/.test(stepPart) || Number(stepPart) < 1) return false;
    step = Number(stepPart);
  }
  if (rangePart === "*") return stepPart === undefined || step >= 1;
  const rangeSplit = rangePart.split("-");
  if (rangeSplit.length > 2 || rangeSplit.some((part) => part === "")) return false;
  const [startText, endText] = rangeSplit;
  if (!/^\d+$/.test(startText)) return false;
  const start = Number(startText);
  if (start < min || start > max) return false;
  if (endText === undefined) {
    // A bare value may not carry a step: "5/2" is an invalid range/step combination.
    return stepPart === undefined;
  }
  if (!/^\d+$/.test(endText)) return false;
  const end = Number(endText);
  return end >= start && end <= max;
}

/**
 * Validates the schedules the platform actually supports:
 * - the two approved `@`-forms (`@event`, `@on-demand`), or
 * - a numeric five-field cron expression (minute, hour, day of month, month, day of week).
 *
 * Deliberate limitations: no named months/weekdays, no `?` or second fields, no `@hourly`-style
 * macros, and no wrapping ranges (e.g. `5-2`). Every field is range-checked and steps must be
 * positive integers, so a typo like an invalid step value is rejected instead of silently
 * disabling the agent.
 */
export function isValidAgentSchedule(value: string): boolean {
  const schedule = value.trim();
  if (ALLOWED_AT_SCHEDULES.has(schedule)) return true;
  if (/\s{2,}/.test(schedule) || !schedule.includes(" ")) return false;
  const fields = schedule.split(/\s+/);
  if (fields.length !== 5) return false;
  return fields.every((field, index) => {
    const [min, max] = CRON_FIELD_BOUNDS[index];
    const elements = field.split(",");
    if (elements.some((element) => element === "")) return false;
    return elements.every((element) => isValidCronElement(element, min, max));
  });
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

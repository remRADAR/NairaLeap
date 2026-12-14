import { describe, expect, test } from "bun:test";
import {
  canStartAgent,
  getAgentOperationalState,
  isValidAgentSchedule,
  parseRateProfile,
  redactAuditDetail,
  type AgentConfiguration,
} from "../src/features/agent-operations/policy";

const configuration: AgentConfiguration = {
  agent_id: "A_scout",
  enabled: 1,
  paused: 0,
  schedule_cron: "*/30 * * * *",
  shadow_mode: 1,
  rate_profile: '{"maxItemsPerRun":50}',
  policy_version: "phase-b-v1",
  updated_by: null,
  updated_at: "2026-12-14T00:00:00.000Z",
};

describe("agent operating policy", () => {
  test("blocks every agent when the global emergency stop is active", () => {
    expect(canStartAgent(configuration, true)).toEqual({
      allowed: false,
      reason: "EMERGENCY_STOP",
    });
  });

  test("blocks disabled and paused agents independently", () => {
    expect(canStartAgent({ enabled: 0, paused: 0 }, false)).toEqual({
      allowed: false,
      reason: "DISABLED",
    });
    expect(canStartAgent({ enabled: 1, paused: 1 }, false)).toEqual({
      allowed: false,
      reason: "PAUSED",
    });
    expect(canStartAgent({ enabled: 1, paused: 0 }, false)).toEqual({ allowed: true });
  });

  test("derives explicit operational states from configuration and latest execution", () => {
    expect(getAgentOperationalState(configuration, null)).toBe("IDLE");
    expect(getAgentOperationalState({ ...configuration, paused: 1 }, null)).toBe("PAUSED");
    expect(getAgentOperationalState(configuration, { outcome: null, finished_at: null })).toBe(
      "RUNNING",
    );
    expect(getAgentOperationalState(configuration, { outcome: "error", finished_at: "now" })).toBe(
      "FAILED",
    );
    expect(getAgentOperationalState(configuration, { outcome: "ok", finished_at: "now" })).toBe(
      "COMPLETED",
    );
  });

  test("accepts only finite non-negative numeric rate limits", () => {
    expect(
      parseRateProfile('{"maxItemsPerRun":50,"windowSeconds":60,"bad":"50","negative":-1}'),
    ).toEqual({
      maxItemsPerRun: 50,
      windowSeconds: 60,
    });
    expect(parseRateProfile("not-json")).toEqual({});
  });

  test("redacts credentials recursively and bounds oversized strings", () => {
    const result = redactAuditDetail({
      token: "do-not-store",
      nested: { apiKey: "also-secret", value: "safe" },
      long: "x".repeat(5000),
    }) as { token: string; nested: { apiKey: string; value: string }; long: string };
    expect(result.token).toBe("[REDACTED]");
    expect(result.nested.apiKey).toBe("[REDACTED]");
    expect(result.nested.value).toBe("safe");
    expect(result.long.length).toBe(4097);
  });

  test("redacts adversarial credential keys and credential-shaped values in arrays", () => {
    const result = redactAuditDetail({
      credentials: "sk-live-abc12345",
      authHeader: "Bearer eyJabc12345",
      values: ["Bearer eyJabc12345", "password=secret", "safe"],
    }) as { credentials: string; authHeader: string; values: string[] };
    expect(result.credentials).toBe("[REDACTED]");
    expect(result.authHeader).toBe("[REDACTED]");
    expect(result.values).toEqual(["[REDACTED]", "[REDACTED]", "safe"]);
  });

  test("accepts five-field cron and approved event forms only", () => {
    expect(isValidAgentSchedule("*/30 * * * *")).toBe(true);
    expect(isValidAgentSchedule("@event")).toBe(true);
    expect(isValidAgentSchedule("@on-demand")).toBe(true);
    expect(isValidAgentSchedule("*/3o")).toBe(false);
    expect(isValidAgentSchedule("@anything")).toBe(false);
  });
});

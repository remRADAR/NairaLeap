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

  test("redacts credential-shaped values embedded in plain strings and nested structures", () => {
    const result = redactAuditDetail({
      note: "request failed with authorization: Bearer abcd1234567890abcdef12; retrying",
      mixed: "the jwt eyJhbGciOiJIUzI1NiJ9.e30.abc12345 was rejected",
      assignment: "password=hunter2 was rotated",
      nestedArray: [
        { cookie: "session=abc123", keep: "visible" },
        ["Bearer abcdef1234567890abcd", { apiKey: "sk-live-zzzz12345678" }],
      ],
    }) as Record<string, unknown>;
    expect(result.note).toBe("[REDACTED]");
    expect(result.mixed).toBe("[REDACTED]");
    expect(result.assignment).toBe("[REDACTED]");
    const nested = result.nestedArray as unknown[];
    expect((nested[0] as Record<string, string>).cookie).toBe("[REDACTED]");
    expect((nested[0] as Record<string, string>).keep).toBe("visible");
    expect((nested[1] as string[])[0]).toBe("[REDACTED]");
    expect((nested[1] as Record<string, string>)[1].apiKey).toBe("[REDACTED]");
  });

  test("keeps benign strings that merely look adjacent to secret patterns", () => {
    const result = redactAuditDetail({
      reference: "task-12345678 completed",
      policyNote: "password policy updated for Q3",
      plain: "awaiting authorization from the compliance team",
    }) as Record<string, string>;
    expect(result.reference).toBe("task-12345678 completed");
    expect(result.policyNote).toBe("password policy updated for Q3");
    expect(result.plain).toBe("awaiting authorization from the compliance team");
  });

  test("accepts five-field cron and approved event forms only", () => {
    expect(isValidAgentSchedule("*/30 * * * *")).toBe(true);
    expect(isValidAgentSchedule("@event")).toBe(true);
    expect(isValidAgentSchedule("@on-demand")).toBe(true);
    expect(isValidAgentSchedule("@anything")).toBe(false);
  });

  test("accepts representative valid cron expressions across all five fields", () => {
    const valid = [
      "0 0 1 1 *",
      "15,45 */6 1-15 1,7 0-7",
      "0-23/2 * * * *",
      "* * * * 7",
      "5 5 5 5 5",
      "59 23 31 12 0",
    ];
    for (const schedule of valid) expect(isValidAgentSchedule(schedule)).toBe(true);
  });

  test("rejects malformed, out-of-range, and invalid step cron expressions", () => {
    const invalid = [
      "*/3o * * * *",
      "*/0 * * * *",
      "5/2 * * * *",
      "1-5/0 * * * *",
      "5-2 * * * *",
      "60 * * * *",
      "* 24 * * *",
      "* * 0 * *",
      "* * * 13 *",
      "* * * * 8",
      "* * * *",
      "* * * * * *",
      "1,,2 * * * *",
      "*/30  * * *",
      "* * * * *extra",
    ];
    for (const schedule of invalid) expect(isValidAgentSchedule(schedule)).toBe(false);
  });
});

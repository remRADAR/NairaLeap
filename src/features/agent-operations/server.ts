import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  appendAgentAudit,
  getAgentOperationsD1,
  listRecentAgentAudits,
  listAgentConfigurations,
  listRecentAgentExecutions,
  readEmergencyStop,
  setEmergencyStop as persistEmergencyStop,
  updateAgentConfiguration,
} from "./d1";
import {
  AGENT_IDS,
  getAgentOperationalState,
  parseRateProfile,
  type AgentConfiguration,
} from "./policy";

async function requireAdmin() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.app_metadata?.role !== "admin") {
    throw new Error("You must be an admin to manage agent operations.");
  }
  return data.user;
}

const agentId = z.enum(AGENT_IDS);
const configurationInput = z.object({
  agentId,
  enabled: z.boolean(),
  paused: z.boolean(),
  shadowMode: z.boolean(),
  scheduleCron: z.string().trim().min(1).max(120),
  rateProfile: z.record(z.number().finite().min(0)).default({}),
});

export const getAgentOperationsState = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const db = await getAgentOperationsD1();
  if (!db) throw new Error("Agent Operations persistence is not configured in this deployment.");

  const [configurations, emergencyStop, executions, audits] = await Promise.all([
    listAgentConfigurations(db),
    readEmergencyStop(db),
    listRecentAgentExecutions(db, 100),
    listRecentAgentAudits(db, 100),
  ]);
  const latestByAgent = new Map<string, (typeof executions)[number]>();
  for (const execution of executions) {
    if (!latestByAgent.has(execution.agent_id)) latestByAgent.set(execution.agent_id, execution);
  }
  const agents = configurations.map((configuration) => ({
    ...configuration,
    state: getAgentOperationalState(configuration, latestByAgent.get(configuration.agent_id)),
    rateLimits: parseRateProfile(configuration.rate_profile),
  }));
  return { agents, emergencyStop, executions, audits };
});

export const updateAgentOperationsConfiguration = createServerFn({ method: "POST" })
  .validator((input: unknown) => configurationInput.parse(input))
  .handler(async ({ data }) => {
    const user = await requireAdmin();
    const db = await getAgentOperationsD1();
    if (!db) throw new Error("Agent Operations persistence is not configured in this deployment.");

    const configuration = await updateAgentConfiguration(db, {
      agent_id: data.agentId,
      enabled: data.enabled ? 1 : 0,
      paused: data.paused ? 1 : 0,
      shadow_mode: data.shadowMode ? 1 : 0,
      schedule_cron: data.scheduleCron,
      rate_profile: JSON.stringify(data.rateProfile),
      updated_by: user.id,
    });
    await appendAgentAudit(db, {
      actor_id: user.id,
      event_type: "agent.configuration_updated",
      subject_type: "agent",
      subject_id: data.agentId,
      detail: JSON.stringify({
        enabled: data.enabled,
        paused: data.paused,
        shadowMode: data.shadowMode,
        scheduleCron: data.scheduleCron,
        rateProfile: data.rateProfile,
      }),
    });
    return configuration;
  });

export const setAgentEmergencyStop = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ active: z.boolean(), reason: z.string().trim().max(500).default("") }).parse(input),
  )
  .handler(async ({ data }) => {
    const user = await requireAdmin();
    const db = await getAgentOperationsD1();
    if (!db) throw new Error("Agent Operations persistence is not configured in this deployment.");

    const emergencyStop = await persistEmergencyStop(db, {
      active: data.active,
      actorId: user.id,
      reason: data.reason,
    });
    await appendAgentAudit(db, {
      actor_id: user.id,
      event_type: data.active
        ? "governance.emergency_stop_activated"
        : "governance.emergency_stop_cleared",
      subject_type: "governance",
      subject_id: "global",
      detail: JSON.stringify({ reason: data.reason }),
    });
    return emergencyStop;
  });

export type AgentOperationsConfiguration = AgentConfiguration;

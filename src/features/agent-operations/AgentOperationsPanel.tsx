import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Pause, Play, RefreshCw, ShieldCheck } from "lucide-react";
import {
  getAgentOperationsState,
  setAgentEmergencyStop,
  updateAgentOperationsConfiguration,
} from "./server";
import { isValidAgentSchedule } from "./policy";

const stateStyles: Record<string, string> = {
  IDLE: "bg-[#f2f4f7] text-[#475467]",
  RUNNING: "bg-[#e8f1ff] text-[#175cd3]",
  PAUSED: "bg-[#fff4e5] text-[#b54708]",
  FAILED: "bg-[#fff1f3] text-[#c01048]",
  AWAITING_REVIEW: "bg-[#fff4e5] text-[#b54708]",
  COMPLETED: "bg-[#ecfdf3] text-[#027a48]",
};

type OperationsState = Awaited<ReturnType<typeof getAgentOperationsState>>;
type Agent = OperationsState["agents"][number];

const formatJson = (value: string) => {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return "{}";
  }
};

export function AgentOperationsPanel() {
  const [operations, setOperations] = useState<OperationsState | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState("");
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      setOperations(await getAgentOperationsState());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Agent Operations could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV) void load();
  }, [load]);

  const latestByAgent = useMemo(() => {
    const result = new Map<string, OperationsState["executions"][number]>();
    for (const execution of operations?.executions ?? []) {
      if (!result.has(execution.agent_id)) result.set(execution.agent_id, execution);
    }
    return result;
  }, [operations]);

  if (!import.meta.env.DEV) {
    return (
      <section className="rounded-2xl border border-[#eadffb] bg-[#fbf9ff] p-6">
        <p className="flex items-center gap-2 text-xs font-bold text-[#6f23dd]">
          <ShieldCheck className="h-4 w-4" /> Development-only control surface
        </p>
        <h2 className="mt-2 text-xl font-black text-[#262638]">
          Agent Operations is disabled here.
        </h2>
        <p className="mt-2 text-sm leading-6 text-[#66667a]">
          This review panel is intentionally unavailable outside development builds. Agent consumers
          are not activated by this interface.
        </p>
      </section>
    );
  }

  const toggleEmergencyStop = async () => {
    if (!operations) return;
    const active = !operations.emergencyStop.active;
    if (
      active &&
      !window.confirm("Activate the global emergency stop? New agent work will be blocked.")
    ) {
      return;
    }
    if (
      !active &&
      !window.confirm(
        "Clear the global emergency stop? Agents remain disabled unless separately enabled.",
      )
    ) {
      return;
    }
    setSaving("global-stop");
    setError("");
    setNotice("");
    try {
      const emergencyStop = await setAgentEmergencyStop({
        data: { active, reason: stopReason.trim(), idempotencyKey: `stop:${active}:${Date.now()}` },
      });
      setOperations((current) => (current ? { ...current, emergencyStop } : current));
      setStopReason("");
      setNotice(
        active
          ? "Global emergency stop activated. Every consumer is blocked until it is cleared."
          : "Global emergency stop cleared. Agents remain disabled unless separately enabled.",
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The emergency stop could not be changed.",
      );
    } finally {
      setSaving(null);
    }
  };

  const saveAgent = async (agent: Agent, patch: Partial<Agent>) => {
    setSaving(agent.agent_id);
    setError("");
    setNotice("");
    try {
      const updated = await updateAgentOperationsConfiguration({
        data: {
          agentId: agent.agent_id as
            | "A_scout"
            | "B_verify"
            | "C_writer"
            | "D_social"
            | "E_services",
          enabled: Boolean(patch.enabled ?? agent.enabled),
          paused: Boolean(patch.paused ?? agent.paused),
          shadowMode: Boolean(patch.shadow_mode ?? agent.shadow_mode),
          scheduleCron: String(patch.schedule_cron ?? agent.schedule_cron),
          rateProfile: patch.rateLimits ?? agent.rateLimits,
          expectedUpdatedAt: agent.updated_at,
          idempotencyKey: `config:${agent.agent_id}:${Date.now()}`,
        },
      });
      setOperations((current) =>
        current
          ? {
              ...current,
              agents: current.agents.map((item) =>
                item.agent_id === agent.agent_id
                  ? { ...item, ...updated, rateLimits: JSON.parse(updated.rate_profile) }
                  : item,
              ),
            }
          : current,
      );
      if (patch.schedule_cron !== undefined) {
        setScheduleDrafts((current) => ({ ...current, [agent.agent_id]: "" }));
      }
      setNotice(
        patch.schedule_cron !== undefined
          ? `Schedule for ${agent.agent_id.replace("_", " ")} saved.`
          : `Configuration for ${agent.agent_id.replace("_", " ")} saved.`,
      );
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      if (message.includes("AGENT_CONFIGURATION_CONFLICT")) {
        setError(
          `The saved configuration for ${agent.agent_id.replace("_", " ")} changed elsewhere. Reloading the latest state; re-apply your change if it is still needed.`,
        );
        void load();
      } else {
        setError(message || "The agent configuration could not be saved.");
      }
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-2xl border border-[#eadffb] bg-[#fbf9ff] p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
              <ShieldCheck className="h-3.5 w-3.5" /> Development-only Agent Operations
            </p>
            <h2 className="mt-2 text-2xl font-black text-[#262638]">Govern the foundation.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77778a]">
              This panel reads and mutates the Phase B D1 records through server-authorized
              functions. It does not simulate jobs, publish content, or activate an agent consumer.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-[#e5dafa] px-3 py-2 text-xs font-bold text-[#6f23dd] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-[#f1c5c5] bg-[#fff5f5] p-4 text-xs font-semibold text-[#a33a3a]"
        >
          {error}
        </div>
      ) : null}

      {!error && notice ? (
        <div
          role="status"
          className="rounded-xl border border-[#bfe3cb] bg-[#f0faf3] p-4 text-xs font-semibold text-[#027a48]"
        >
          {notice}
        </div>
      ) : null}

      {loading && !operations ? (
        <div className="rounded-2xl border border-[#e8e1f1] bg-white p-8 text-sm text-[#77778a]">
          Loading live Agent Operations state…
        </div>
      ) : operations ? (
        <>
          <div
            className={`rounded-2xl border p-5 ${operations.emergencyStop.active ? "border-[#f1c5c5] bg-[#fff5f5]" : "border-[#e8e1f1] bg-white"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-xs font-bold text-[#262638]">
                  <AlertTriangle
                    className={`h-4 w-4 ${operations.emergencyStop.active ? "text-[#b42318]" : "text-[#98a2b3]"}`}
                  />
                  Global emergency stop
                </p>
                <p className="mt-1 text-xs leading-5 text-[#77778a]">
                  {operations.emergencyStop.active
                    ? `Active${operations.emergencyStop.set_at ? ` since ${new Date(operations.emergencyStop.set_at).toLocaleString()}` : ""}.`
                    : "Inactive. Every future consumer must still check this flag before work."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void toggleEmergencyStop()}
                disabled={saving === "global-stop"}
                className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-white disabled:opacity-50 ${operations.emergencyStop.active ? "bg-[#667085]" : "bg-[#b42318]"}`}
              >
                {operations.emergencyStop.active ? (
                  <Play className="h-3.5 w-3.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
                {operations.emergencyStop.active ? "Clear stop" : "Activate stop"}
              </button>
            </div>
            <label className="mt-4 block text-[10px] font-bold uppercase tracking-[0.12em] text-[#858598]">
              Audit reason
              <input
                value={stopReason}
                onChange={(event) => setStopReason(event.target.value)}
                maxLength={500}
                placeholder="Why is this control changing?"
                className="studio-input mt-2 normal-case tracking-normal"
              />
            </label>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            {operations.agents.map((agent) => {
              const latest = latestByAgent.get(agent.agent_id);
              const isSaving = saving === agent.agent_id;
              const scheduleDraft = scheduleDrafts[agent.agent_id] ?? "";
              const scheduleDirty = scheduleDraft.trim().length > 0;
              const scheduleValid = isValidAgentSchedule(scheduleDraft);
              return (
                <article
                  key={agent.agent_id}
                  className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
                        {agent.agent_id}
                      </p>
                      <h3 className="mt-1 text-lg font-black text-[#262638]">
                        {agent.agent_id.replace("_", " ")}
                      </h3>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${stateStyles[agent.state] ?? stateStyles.IDLE}`}
                    >
                      {agent.state}
                    </span>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#4f4f61]">
                      <input
                        type="checkbox"
                        checked={agent.enabled === 1}
                        onChange={(event) =>
                          void saveAgent(agent, { enabled: event.target.checked ? 1 : 0 })
                        }
                        disabled={isSaving}
                      />
                      Enabled
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#4f4f61]">
                      <input
                        type="checkbox"
                        checked={agent.paused === 1}
                        onChange={(event) =>
                          void saveAgent(agent, { paused: event.target.checked ? 1 : 0 })
                        }
                        disabled={isSaving}
                      />
                      Paused
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#4f4f61]">
                      <input
                        type="checkbox"
                        checked={agent.shadow_mode === 1}
                        onChange={(event) =>
                          void saveAgent(agent, { shadow_mode: event.target.checked ? 1 : 0 })
                        }
                        disabled={isSaving}
                      />
                      Shadow mode
                    </label>
                    <label className="grid gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#858598]">
                      Schedule
                      <input
                        value={scheduleDraft || agent.schedule_cron}
                        onChange={(event) =>
                          setScheduleDrafts((current) => ({
                            ...current,
                            [agent.agent_id]: event.target.value,
                          }))
                        }
                        disabled={isSaving}
                        aria-invalid={scheduleDirty && !scheduleValid}
                        className="studio-input text-xs normal-case tracking-normal"
                      />
                      {scheduleDirty && !scheduleValid ? (
                        <span role="alert" className="font-semibold normal-case text-[#a33a3a]">
                          Not a valid schedule. Use @event, @on-demand, or a five-field cron
                          expression.
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          void saveAgent(agent, { schedule_cron: scheduleDraft.trim() })
                        }
                        disabled={isSaving || !scheduleDirty || !scheduleValid}
                        className="mt-1 rounded-lg bg-[#7a2ce2] px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50"
                      >
                        Save schedule
                      </button>
                    </label>
                  </div>
                  <div className="mt-4 rounded-xl bg-[#fbf9ff] p-3 text-xs text-[#66667a]">
                    <p className="font-bold text-[#4f4f61]">Rate profile</p>
                    <pre className="mt-2 overflow-auto whitespace-pre-wrap text-[11px]">
                      {formatJson(agent.rate_profile)}
                    </pre>
                  </div>
                  <div className="mt-4 flex items-center gap-2 text-[11px] text-[#858598]">
                    {latest?.outcome === "ok" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#027a48]" />
                    ) : null}
                    <span>
                      Policy {agent.policy_version} · Updated{" "}
                      {new Date(agent.updated_at).toLocaleString()}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)]">
            <h3 className="text-lg font-black text-[#262638]">Recent execution evidence</h3>
            <p className="mt-1 text-xs text-[#77778a]">
              Only persisted execution records are shown; this panel does not invent activity.
            </p>
            {operations.executions.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
                No agent executions recorded.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-[#eeeaf6] text-[10px] uppercase tracking-[0.12em] text-[#858598]">
                    <tr>
                      <th className="px-3 py-2">Agent</th>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Outcome</th>
                      <th className="px-3 py-2">Started</th>
                      <th className="px-3 py-2">Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {operations.executions.map((execution) => (
                      <tr key={execution.id} className="border-b border-[#f4f0f8]">
                        <td className="px-3 py-2 font-semibold">{execution.agent_id}</td>
                        <td className="px-3 py-2">{execution.action}</td>
                        <td className="px-3 py-2">{execution.outcome}</td>
                        <td className="px-3 py-2">
                          {new Date(execution.started_at).toLocaleString()}
                        </td>
                        <td className="px-3 py-2">{execution.error_class ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)]">
            <h3 className="text-lg font-black text-[#262638]">Recent audit history</h3>
            <p className="mt-1 text-xs text-[#77778a]">
              Append-only governance events returned from D1. There is no delete action in this UI.
            </p>
            {operations.audits.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
                No audit events recorded.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-[#eeeaf6] text-[10px] uppercase tracking-[0.12em] text-[#858598]">
                    <tr>
                      <th className="px-3 py-2">Event</th>
                      <th className="px-3 py-2">Actor</th>
                      <th className="px-3 py-2">Subject</th>
                      <th className="px-3 py-2">Created</th>
                      <th className="px-3 py-2">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {operations.audits.map((audit) => (
                      <tr key={audit.id} className="border-b border-[#f4f0f8]">
                        <td className="px-3 py-2 font-semibold">{audit.event_type}</td>
                        <td className="px-3 py-2">{audit.actor_id}</td>
                        <td className="px-3 py-2">
                          {audit.subject_type}:{audit.subject_id}
                        </td>
                        <td className="px-3 py-2">{new Date(audit.created_at).toLocaleString()}</td>
                        <td className="max-w-[280px] truncate px-3 py-2">{audit.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

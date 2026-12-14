-- Phase B governance hardening: additive concurrency, idempotency, and stop history metadata.
ALTER TABLE agent_executions ADD COLUMN idempotency_key TEXT;
ALTER TABLE agent_audit_log ADD COLUMN idempotency_key TEXT;
ALTER TABLE governance_emergency_stop ADD COLUMN cleared_by TEXT;
ALTER TABLE governance_emergency_stop ADD COLUMN cleared_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS agent_executions_idempotency_idx
  ON agent_executions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agent_audit_log_idempotency_idx
  ON agent_audit_log (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

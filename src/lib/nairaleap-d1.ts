import type { Json } from "./supabase/types";

export type D1ServiceRequest = {
  id: string;
  user_id: string;
  service_id: string;
  schema_version: string;
  status: "draft" | "submitted" | "in_review" | "resolved" | "rejected";
  submitted_payload: Json;
  idempotency_key: string;
  source: "portal" | "admin" | "integration";
  created_at: string;
  updated_at: string;
};

type D1ServiceRequestRow = Omit<D1ServiceRequest, "submitted_payload"> & {
  submitted_payload: string;
};

export async function getNairaLeapD1(): Promise<D1Database | null> {
  const cloudflareEnv = (
    globalThis as typeof globalThis & { __env__?: { NAIRALEAP_DB?: D1Database } }
  ).__env__;
  return cloudflareEnv?.NAIRALEAP_DB ?? null;
}

function parseRow(row: D1ServiceRequestRow): D1ServiceRequest {
  let payload: Json = {};
  try {
    payload = JSON.parse(row.submitted_payload) as Json;
  } catch {
    // A single malformed payload must not take down the whole request list.
    console.error(`Could not parse submitted_payload for service request ${row.id}`);
  }
  return {
    ...row,
    submitted_payload: payload,
  };
}

export async function findD1ServiceRequestByIdempotency(
  db: D1Database,
  userId: string,
  idempotencyKey: string,
): Promise<D1ServiceRequest | null> {
  const result = await db
    .prepare(
      `select id, user_id, service_id, schema_version, status, submitted_payload,
              idempotency_key, source, created_at, updated_at
         from service_requests
        where user_id = ?1 and idempotency_key = ?2
        limit 1`,
    )
    .bind(userId, idempotencyKey)
    .first<D1ServiceRequestRow>();

  return result ? parseRow(result) : null;
}

export async function insertD1ServiceRequest(
  db: D1Database,
  request: Omit<D1ServiceRequest, "submitted_payload"> & { submitted_payload: Json },
): Promise<D1ServiceRequest> {
  await db
    .prepare(
      `insert into service_requests
        (id, user_id, service_id, schema_version, status, submitted_payload,
         idempotency_key, source, created_at, updated_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
    .bind(
      request.id,
      request.user_id,
      request.service_id,
      request.schema_version,
      request.status,
      JSON.stringify(request.submitted_payload),
      request.idempotency_key,
      request.source,
      request.created_at,
      request.updated_at,
    )
    .run();

  return request;
}

export async function listD1ServiceRequestsForUser(
  db: D1Database,
  userId: string,
): Promise<D1ServiceRequest[]> {
  const result = await db
    .prepare(
      `select id, user_id, service_id, schema_version, status, submitted_payload,
              idempotency_key, source, created_at, updated_at
         from service_requests
        where user_id = ?1
        order by created_at desc`,
    )
    .bind(userId)
    .all<D1ServiceRequestRow>();

  return result.results.map(parseRow);
}

export async function listAllD1ServiceRequests(db: D1Database): Promise<D1ServiceRequest[]> {
  const result = await db
    .prepare(
      `select id, user_id, service_id, schema_version, status, submitted_payload,
              idempotency_key, source, created_at, updated_at
         from service_requests
        order by created_at desc
        limit 10000`,
    )
    .all<D1ServiceRequestRow>();

  return result.results.map(parseRow);
}

export type ServiceRequestQueueSort =
  | "newest"
  | "oldest"
  | "customer-asc"
  | "customer-desc"
  | "status";

export interface ServiceRequestQueueFilters {
  status?: string;
  serviceId?: string;
  query?: string;
  sortBy?: ServiceRequestQueueSort;
}

const QUEUE_ORDER_BY: Record<ServiceRequestQueueSort, string> = {
  newest: "created_at desc",
  oldest: "created_at asc",
  "customer-asc":
    "lower(coalesce(json_extract(submitted_payload, '$.contactName'), 'customer')) asc, created_at desc",
  "customer-desc":
    "lower(coalesce(json_extract(submitted_payload, '$.contactName'), 'customer')) desc, created_at desc",
  status: "status asc, created_at desc",
};

function buildQueueWhere(filters: ServiceRequestQueueFilters): {
  clause: string;
  params: unknown[];
} {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.status && filters.status !== "all") {
    params.push(filters.status);
    clauses.push(`status = ?${params.length}`);
  }
  if (filters.serviceId && filters.serviceId !== "all") {
    params.push(filters.serviceId);
    clauses.push(`service_id = ?${params.length}`);
  }

  const term = filters.query?.trim().toLowerCase();
  if (term) {
    params.push(`%${term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`);
    const index = params.length;
    clauses.push(
      `(lower(id) like ?${index} escape '\\'
        or lower(user_id) like ?${index} escape '\\'
        or lower(service_id) like ?${index} escape '\\'
        or lower(status) like ?${index} escape '\\'
        or lower(submitted_payload) like ?${index} escape '\\')`,
    );
  }

  return {
    clause: clauses.length > 0 ? `where ${clauses.join(" and ")}` : "",
    params,
  };
}

/**
 * One page of the admin request queue plus the real total for the current filters.
 * Paging happens in SQL, so the queue has no row ceiling.
 */
export async function listAllD1ServiceRequestsPage(
  db: D1Database,
  filters: ServiceRequestQueueFilters,
  page: number,
  pageSize: number,
): Promise<{ requests: D1ServiceRequest[]; total: number }> {
  const safePageSize = Math.min(Math.max(Math.trunc(pageSize) || 10, 1), 100);
  const safePage = Math.max(Math.trunc(page) || 1, 1);
  const offset = (safePage - 1) * safePageSize;
  const { clause, params } = buildQueueWhere(filters);
  const orderBy = QUEUE_ORDER_BY[filters.sortBy ?? "newest"] ?? QUEUE_ORDER_BY.newest;

  const countStatement = db.prepare(`select count(*) as total from service_requests ${clause}`);
  const pageStatement = db.prepare(
    `select id, user_id, service_id, schema_version, status, submitted_payload,
            idempotency_key, source, created_at, updated_at
       from service_requests
       ${clause}
      order by ${orderBy}
      limit ?${params.length + 1} offset ?${params.length + 2}`,
  );

  const [countResult, pageResult] = await Promise.all([
    (params.length > 0 ? countStatement.bind(...params) : countStatement).first<{
      total: number;
    }>(),
    (params.length > 0 ? pageStatement.bind(...params) : pageStatement)
      .bind(safePageSize, offset)
      .all<D1ServiceRequestRow>(),
  ]);

  return {
    requests: pageResult.results.map(parseRow),
    total: countResult?.total ?? 0,
  };
}

/** Every row matching the filters, for CSV export. Capped so an export cannot hang. */
export async function listAllD1ServiceRequestsForExport(
  db: D1Database,
  filters: ServiceRequestQueueFilters,
  limit = 10000,
): Promise<D1ServiceRequest[]> {
  const { clause, params } = buildQueueWhere(filters);
  const orderBy = QUEUE_ORDER_BY[filters.sortBy ?? "newest"] ?? QUEUE_ORDER_BY.newest;
  const statement = db.prepare(
    `select id, user_id, service_id, schema_version, status, submitted_payload,
            idempotency_key, source, created_at, updated_at
       from service_requests
       ${clause}
      order by ${orderBy}
      limit ?${params.length + 1}`,
  );
  const result = await (params.length > 0 ? statement.bind(...params) : statement)
    .bind(limit)
    .all<D1ServiceRequestRow>();

  return result.results.map(parseRow);
}

export async function updateD1ServiceRequestStatus(
  db: D1Database,
  requestId: string,
  status: D1ServiceRequest["status"],
  updatedAt: string,
): Promise<Pick<D1ServiceRequest, "id" | "status" | "updated_at">> {
  await db
    .prepare("update service_requests set status = ?1, updated_at = ?2 where id = ?3")
    .bind(status, updatedAt, requestId)
    .run();

  const result = await db
    .prepare("select id, status, updated_at from service_requests where id = ?1 limit 1")
    .bind(requestId)
    .first<Pick<D1ServiceRequest, "id" | "status" | "updated_at">>();

  if (!result) throw new Error("We could not find this service request after updating it.");
  return result;
}

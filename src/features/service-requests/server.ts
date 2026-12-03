import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  getNairaLeapD1,
  listAllD1ServiceRequestsForExport,
  listAllD1ServiceRequestsPage,
  listD1ServiceRequestsForUser,
  updateD1ServiceRequestStatus,
  type ServiceRequestQueueFilters,
  type ServiceRequestQueueSort,
} from "@/lib/nairaleap-d1";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import type { ServiceRequestStatus } from "./types";

type ServiceRequestListItem = Pick<
  Database["public"]["Tables"]["service_requests"]["Row"],
  | "id"
  | "user_id"
  | "service_id"
  | "schema_version"
  | "status"
  | "source"
  | "submitted_payload"
  | "created_at"
  | "updated_at"
>;

type AdminServiceRequest = ServiceRequestListItem;

async function requireAdmin() {
  const supabase = getSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  const role = authData.user?.app_metadata?.role;

  if (authError || !authData.user || role !== "admin") {
    throw new Error("You must be an admin to review customer requests.");
  }

  return supabase;
}

export const listMyServiceRequests = createServerFn({ method: "GET" }).handler(async () => {
  const supabase = getSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();

  if (authError || !authData.user) {
    throw new Error("You must be signed in to view your requests.");
  }

  const d1 = await getNairaLeapD1();
  if (d1) return { requests: await listD1ServiceRequestsForUser(d1, authData.user.id) };

  const { data, error } = await supabase
    .from("service_requests")
    .select(
      "id, service_id, schema_version, status, source, submitted_payload, created_at, updated_at",
    )
    .eq("user_id", authData.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    throw new Error("We could not load your service requests.");
  }

  return { requests: (data ?? []) as ServiceRequestListItem[] };
});

const adminQueueSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
  status: z.string().default("all"),
  serviceId: z.string().default("all"),
  query: z.string().default(""),
  sortBy: z.enum(["newest", "oldest", "customer-asc", "customer-desc", "status"]).default("newest"),
});

type AdminQueueInput = z.infer<typeof adminQueueSchema>;

const SUPABASE_SORT: Record<ServiceRequestQueueSort, { column: string; ascending: boolean }> = {
  newest: { column: "created_at", ascending: false },
  oldest: { column: "created_at", ascending: true },
  "customer-asc": { column: "created_at", ascending: false },
  "customer-desc": { column: "created_at", ascending: false },
  status: { column: "status", ascending: true },
};

function escapeLikeTerm(term: string): string {
  return term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

/**
 * One page of the admin request queue plus the real total for the current filters.
 * Paging happens in the database, so the queue has no row ceiling.
 */
export const listAdminServiceRequests = createServerFn({ method: "GET" })
  .validator((input: unknown) => adminQueueSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const supabase = await requireAdmin();
    const filters: ServiceRequestQueueFilters = {
      status: data.status,
      serviceId: data.serviceId,
      query: data.query,
      sortBy: data.sortBy,
    };

    const d1 = await getNairaLeapD1();
    if (d1) {
      const result = await listAllD1ServiceRequestsPage(d1, filters, data.page, data.pageSize);
      return { ...result, page: data.page, pageSize: data.pageSize };
    }

    const from = (data.page - 1) * data.pageSize;
    const to = from + data.pageSize - 1;
    const sort = SUPABASE_SORT[data.sortBy] ?? SUPABASE_SORT.newest;

    let builder = supabase
      .from("service_requests")
      .select(
        "id, user_id, service_id, schema_version, status, source, submitted_payload, created_at, updated_at",
        { count: "exact" },
      );

    if (data.status !== "all") builder = builder.eq("status", data.status as ServiceRequestStatus);
    if (data.serviceId !== "all") builder = builder.eq("service_id", data.serviceId);

    const term = data.query.trim();
    if (term) {
      const pattern = `%${escapeLikeTerm(term)}%`;
      builder = builder.or(
        [
          `id.ilike.${pattern}`,
          `user_id.ilike.${pattern}`,
          `service_id.ilike.${pattern}`,
          `status.ilike.${pattern}`,
          `submitted_payload::text.ilike.${pattern}`,
        ].join(","),
      );
    }

    const {
      data: rows,
      error,
      count,
    } = await builder.order(sort.column, { ascending: sort.ascending }).range(from, to);

    if (error) {
      console.error(error);
      throw new Error("We could not load the admin request queue.");
    }

    return {
      requests: (rows ?? []) as AdminServiceRequest[],
      total: count ?? 0,
      page: data.page,
      pageSize: data.pageSize,
    };
  });

/** Every request matching the current filters, for CSV export. */
export const exportAdminServiceRequests = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    adminQueueSchema.omit({ page: true, pageSize: true }).parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const supabase = await requireAdmin();
    const filters: ServiceRequestQueueFilters = {
      status: data.status,
      serviceId: data.serviceId,
      query: data.query,
      sortBy: data.sortBy,
    };

    const d1 = await getNairaLeapD1();
    if (d1) return { requests: await listAllD1ServiceRequestsForExport(d1, filters) };

    const sort = SUPABASE_SORT[data.sortBy] ?? SUPABASE_SORT.newest;
    let builder = supabase
      .from("service_requests")
      .select(
        "id, user_id, service_id, schema_version, status, source, submitted_payload, created_at, updated_at",
      );

    if (data.status !== "all") builder = builder.eq("status", data.status as ServiceRequestStatus);
    if (data.serviceId !== "all") builder = builder.eq("service_id", data.serviceId);

    const term = data.query.trim();
    if (term) {
      const pattern = `%${escapeLikeTerm(term)}%`;
      builder = builder.or(
        [
          `id.ilike.${pattern}`,
          `user_id.ilike.${pattern}`,
          `service_id.ilike.${pattern}`,
          `status.ilike.${pattern}`,
          `submitted_payload::text.ilike.${pattern}`,
        ].join(","),
      );
    }

    const { data: rows, error } = await builder
      .order(sort.column, { ascending: sort.ascending })
      .limit(10000);

    if (error) {
      console.error(error);
      throw new Error("We could not export the request queue.");
    }

    return { requests: (rows ?? []) as AdminServiceRequest[] };
  });

const updateAdminServiceRequestSchema = z.object({
  requestId: z.string().uuid(),
  status: z.enum(["submitted", "in_review", "resolved", "rejected"]),
});

export const updateAdminServiceRequest = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateAdminServiceRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const supabase = await requireAdmin();
    const d1 = await getNairaLeapD1();
    if (d1) {
      return {
        request: await updateD1ServiceRequestStatus(
          d1,
          data.requestId,
          data.status as ServiceRequestStatus,
          new Date().toISOString(),
        ),
      };
    }

    const { data: request, error } = await supabase
      .from("service_requests")
      .update({ status: data.status as ServiceRequestStatus })
      .eq("id", data.requestId)
      .select("id, status, updated_at")
      .single();

    if (error) {
      console.error(error);
      throw new Error("We could not update this request status.");
    }

    return { request };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { createAdminNotification } from "@/features/admin-notifications/server";
import { getNairaLeapD1 } from "@/lib/nairaleap-d1";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Call for Writers submissions.
 *
 * A public, validated, idempotent persistence path: the applicant only ever sees a success
 * confirmation after the server has durably stored the application. Identity document details are
 * stored but never returned by list endpoints, never placed in notifications, and never logged;
 * they are readable only through the single-application admin detail endpoint.
 */

export const WRITER_APPLICATION_STATUSES = [
  "new",
  "under_review",
  "shortlisted",
  "accepted",
  "rejected",
  "archived",
] as const;

export type WriterApplicationStatus = (typeof WRITER_APPLICATION_STATUSES)[number];

export const WRITER_APPLICATION_STATUS_LABELS: Record<WriterApplicationStatus, string> = {
  new: "New",
  under_review: "Under Review",
  shortlisted: "Shortlisted",
  accepted: "Accepted",
  rejected: "Rejected",
  archived: "Archived",
};

type WriterApplicationRow = {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  location: string;
  id_type: string;
  id_number: string;
  expertise: string;
  portfolio: string;
  pitch: string;
  consent: number;
  status: WriterApplicationStatus;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
};

export type WriterApplicationSummary = {
  id: string;
  fullName: string;
  email: string;
  location: string;
  expertise: string;
  status: WriterApplicationStatus;
  createdAt: string;
  updatedAt: string;
};

export type WriterApplicationDetail = WriterApplicationSummary & {
  phone: string;
  idType: string;
  idNumber: string;
  portfolio: string;
  pitch: string;
  consent: boolean;
};

export type WriterApplicationEvent = {
  id: string;
  action: string;
  fromStatus: WriterApplicationStatus | null;
  toStatus: WriterApplicationStatus | null;
  actor: string;
  note: string;
  createdAt: string;
};

const toSummary = (row: WriterApplicationRow): WriterApplicationSummary => ({
  id: row.id,
  fullName: row.full_name,
  email: row.email,
  location: row.location,
  expertise: row.expertise,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toDetail = (row: WriterApplicationRow): WriterApplicationDetail => ({
  ...toSummary(row),
  phone: row.phone,
  idType: row.id_type,
  idNumber: row.id_number,
  portfolio: row.portfolio,
  pitch: row.pitch,
  consent: row.consent === 1,
});

const submitWriterApplicationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  phone: z.string().trim().min(7).max(40),
  location: z.string().trim().min(2).max(120),
  idType: z.enum([
    "National Identity Number (NIN)",
    "International passport",
    "Drivers license",
    "Voters card",
  ]),
  idNumber: z.string().trim().min(3).max(60),
  expertise: z.string().trim().min(2).max(300),
  portfolio: z.union([z.literal(""), z.string().trim().url().max(500)]).default(""),
  pitch: z.string().trim().min(30).max(5_000),
  consent: z.literal(true),
  idempotencyKey: z.string().uuid(),
});

export const submitWriterApplication = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitWriterApplicationSchema.parse(input))
  .handler(async ({ data }) => {
    const db = await getNairaLeapD1();
    if (!db) {
      // Never report success without persistence: an unconfigured backend is a hard failure the
      // applicant sees as an error, not as a confirmation.
      throw new Error(
        "Writer applications are not accepting submissions right now. Please try again later.",
      );
    }
    return persistWriterApplication(db, data);
  });

/**
 * The persistence path behind the public submit endpoint: idempotent by application key, and it
 * records the administrator notification only after the row is durably stored. Identity document
 * details stay inside the application record — the notification carries none of them.
 */
export async function persistWriterApplication(
  db: D1Database,
  data: z.infer<typeof submitWriterApplicationSchema>,
): Promise<{ application: WriterApplicationDetail; alreadySubmitted: boolean }> {
  const now = new Date().toISOString();

  const findExisting = () =>
    db
      .prepare(
        `select id, full_name, email, phone, location, id_type, id_number, expertise,
                portfolio, pitch, consent, status, idempotency_key, created_at, updated_at
           from writer_applications
          where idempotency_key = ?1
          limit 1`,
      )
      .bind(data.idempotencyKey)
      .first<WriterApplicationRow>();

  const existing = await findExisting();
  if (existing) return { application: toDetail(existing), alreadySubmitted: true };

  const application: WriterApplicationRow = {
    id: crypto.randomUUID(),
    full_name: data.fullName,
    email: data.email,
    phone: data.phone,
    location: data.location,
    id_type: data.idType,
    id_number: data.idNumber,
    expertise: data.expertise,
    portfolio: data.portfolio,
    pitch: data.pitch,
    consent: 1,
    status: "new",
    idempotency_key: data.idempotencyKey,
    created_at: now,
    updated_at: now,
  };

  try {
    await db
      .prepare(
        `insert into writer_applications
          (id, full_name, email, phone, location, id_type, id_number, expertise,
           portfolio, pitch, consent, status, idempotency_key, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
      )
      .bind(
        application.id,
        application.full_name,
        application.email,
        application.phone,
        application.location,
        application.id_type,
        application.id_number,
        application.expertise,
        application.portfolio,
        application.pitch,
        application.consent,
        application.status,
        application.idempotency_key,
        application.created_at,
        application.updated_at,
      )
      .run();
  } catch (error) {
    // Two submissions racing on the same idempotency key: the winner persisted the row, so the
    // loser reports the stored application instead of a duplicate insert or a false failure.
    const replayed = await findExisting();
    if (replayed) return { application: toDetail(replayed), alreadySubmitted: true };
    throw error;
  }

  // Notification only after confirmed persistence. Generic description: no applicant content,
  // and identity document details never leave the application record.
  try {
    await createAdminNotification(db, {
      source: "writer_application",
      submissionId: application.id,
      title: "New writer application",
      description: "A new Call for Writers application is awaiting editorial review.",
      link: `writers:${application.id}`,
    });
  } catch (error) {
    // The application is stored; a notification hiccup must not turn a persisted submission
    // into a false failure. The application still appears in the Admin Studio queue.
    console.error("Could not record the writer application notification", error);
  }

  return { application: toDetail(application), alreadySubmitted: false };
}

async function requireAdmin() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.app_metadata?.role !== "admin") {
    throw new Error("You must be an admin to review writer applications.");
  }
  return data.user;
}

const listWriterApplicationsSchema = z.object({
  status: z.enum(["all", ...WRITER_APPLICATION_STATUSES]).default("all"),
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

/** One page of the application queue. Identity document fields are never included. */
export const listWriterApplications = createServerFn({ method: "GET" })
  .validator((input: unknown) => listWriterApplicationsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getNairaLeapD1();
    if (!db) return { applications: [] as WriterApplicationSummary[], total: 0 };
    return listWriterApplicationRows(db, data);
  });

export async function listWriterApplicationRows(
  db: D1Database,
  data: z.infer<typeof listWriterApplicationsSchema>,
): Promise<{
  applications: WriterApplicationSummary[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const where = data.status === "all" ? "" : `where status = ?1`;
  const bindings = data.status === "all" ? [] : [data.status];
  const offset = (data.page - 1) * data.pageSize;

  const [rows, counted] = await Promise.all([
    db
      .prepare(
        `select id, full_name, email, phone, location, id_type, id_number, expertise,
                portfolio, pitch, consent, status, idempotency_key, created_at, updated_at
           from writer_applications
           ${where}
          order by created_at desc
          limit ?${bindings.length + 1} offset ?${bindings.length + 2}`,
      )
      .bind(...bindings, data.pageSize, offset)
      .all<WriterApplicationRow>(),
    db
      .prepare(`select count(*) as total from writer_applications ${where}`)
      .bind(...bindings)
      .first<{ total: number }>(),
  ]);

  return {
    applications: rows.results.map(toSummary),
    total: Number(counted?.total ?? 0),
    page: data.page,
    pageSize: data.pageSize,
  };
}

const getWriterApplicationInput = z.object({ applicationId: z.string().min(1).max(120) });

/** The full application record including identity details. Admin-only, one record at a time. */
export const getWriterApplication = createServerFn({ method: "GET" })
  .validator((input: unknown) => getWriterApplicationInput.parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getNairaLeapD1();
    if (!db) return null;
    return readWriterApplicationRecord(db, data.applicationId);
  });

export async function readWriterApplicationRecord(
  db: D1Database,
  applicationId: string,
): Promise<{ application: WriterApplicationDetail; events: WriterApplicationEvent[] } | null> {
  const [row, events] = await Promise.all([
    db
      .prepare(
        `select id, full_name, email, phone, location, id_type, id_number, expertise,
                portfolio, pitch, consent, status, idempotency_key, created_at, updated_at
           from writer_applications
          where id = ?1
          limit 1`,
      )
      .bind(applicationId)
      .first<WriterApplicationRow>(),
    db
      .prepare(
        `select id, action, from_status, to_status, actor, note, created_at
           from writer_application_events
          where application_id = ?1
          order by created_at desc`,
      )
      .bind(applicationId)
      .all<{
        id: string;
        action: string;
        from_status: string | null;
        to_status: string | null;
        actor: string;
        note: string;
        created_at: string;
      }>(),
  ]);

  if (!row) return null;

  return {
    application: toDetail(row),
    events: events.results.map((event) => ({
      id: event.id,
      action: event.action,
      fromStatus: (event.from_status as WriterApplicationStatus | null) ?? null,
      toStatus: (event.to_status as WriterApplicationStatus | null) ?? null,
      actor: event.actor,
      note: event.note,
      createdAt: event.created_at,
    })) satisfies WriterApplicationEvent[],
  };
}

const updateWriterApplicationStatusSchema = z.object({
  applicationId: z.string().min(1).max(120),
  status: z.enum(WRITER_APPLICATION_STATUSES),
  note: z.string().trim().max(1_000).default(""),
});

export const updateWriterApplicationStatus = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateWriterApplicationStatusSchema.parse(input))
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    const db = await getNairaLeapD1();
    if (!db) throw new Error("Writer application review is not available in this deployment.");
    return changeWriterApplicationStatus(db, {
      applicationId: data.applicationId,
      status: data.status,
      actor: admin.email ?? admin.id,
      note: data.note,
    });
  });

/** A status change always appends an audit event; a no-op change records nothing. */
export async function changeWriterApplicationStatus(
  db: D1Database,
  input: {
    applicationId: string;
    status: WriterApplicationStatus;
    actor: string;
    note: string;
  },
): Promise<{ application: WriterApplicationDetail }> {
  const row = await db
    .prepare(
      `select id, full_name, email, phone, location, id_type, id_number, expertise,
              portfolio, pitch, consent, status, idempotency_key, created_at, updated_at
         from writer_applications
        where id = ?1
        limit 1`,
    )
    .bind(input.applicationId)
    .first<WriterApplicationRow>();

  if (!row) throw new Error("This application could not be found.");
  if (row.status === input.status) return { application: toDetail(row) };

  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(`update writer_applications set status = ?1, updated_at = ?2 where id = ?3`)
      .bind(input.status, now, input.applicationId),
    db
      .prepare(
        `insert into writer_application_events
          (id, application_id, action, from_status, to_status, actor, note, created_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        crypto.randomUUID(),
        input.applicationId,
        "status_change",
        row.status,
        input.status,
        input.actor,
        input.note,
        now,
      ),
  ]);

  return { application: toDetail({ ...row, status: input.status, updated_at: now }) };
}

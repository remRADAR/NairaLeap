import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { getNairaLeapD1 } from "@/lib/nairaleap-d1";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Admin notification centre.
 *
 * Notifications are written only by server-side persistence paths, right after a submission is
 * durably stored — never from a frontend form click. A unique dedupe key per (source, submission)
 * makes the insert idempotent, so a retried persistence path can never produce a second
 * notification for the same submission.
 *
 * Notification payloads carry submission metadata only (type, generic description, time, target
 * link). Applicant or customer content — including identity document details — is never placed in
 * a notification; administrators open the linked record in Admin Studio to see the details they
 * are authorised to see.
 */

export type AdminNotificationSource =
  | "writer_application"
  | "service_request"
  | "customer_enquiry"
  | "other";

type AdminNotificationRow = {
  id: string;
  source: AdminNotificationSource;
  submission_id: string;
  title: string;
  description: string;
  link: string;
  read_at: string | null;
  created_at: string;
};

export type AdminNotification = {
  id: string;
  source: AdminNotificationSource;
  submissionId: string;
  title: string;
  description: string;
  link: string;
  readAt: string | null;
  createdAt: string;
};

export type CreateAdminNotificationInput = {
  source: AdminNotificationSource;
  submissionId: string;
  title: string;
  description?: string;
  link?: string;
};

/**
 * Record a notification for a successfully persisted submission. Returns false when a notification
 * for the same submission already exists, so callers can treat this as fire-and-forget: a failed
 * insert must never fail the submission itself.
 */
export async function createAdminNotification(
  db: D1Database,
  input: CreateAdminNotificationInput,
): Promise<boolean> {
  const now = new Date().toISOString();
  const result = await db
    .prepare(
      `insert or ignore into admin_notifications
        (id, source, submission_id, title, description, link, dedupe_key, read_at, created_at)
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, null, ?8)`,
    )
    .bind(
      crypto.randomUUID(),
      input.source,
      input.submissionId,
      input.title,
      input.description ?? "",
      input.link ?? "",
      `${input.source}:${input.submissionId}`,
      now,
    )
    .run();
  return result.meta.changes > 0;
}

async function requireAdmin() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.app_metadata?.role !== "admin") {
    throw new Error("You must be an admin to read administrator notifications.");
  }
  return data.user;
}

const toNotification = (row: AdminNotificationRow): AdminNotification => ({
  id: row.id,
  source: row.source,
  submissionId: row.submission_id,
  title: row.title,
  description: row.description,
  link: row.link,
  readAt: row.read_at,
  createdAt: row.created_at,
});

/** The newest notifications plus the live unread count. Admin-only. */
export const listAdminNotifications = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const db = await getNairaLeapD1();
  if (!db) return { notifications: [] as AdminNotification[], unreadCount: 0 };

  const [rows, unread] = await Promise.all([
    db
      .prepare(
        `select id, source, submission_id, title, description, link, read_at, created_at
           from admin_notifications
          order by created_at desc
          limit 50`,
      )
      .all<AdminNotificationRow>(),
    db
      .prepare(`select count(*) as unread from admin_notifications where read_at is null`)
      .first<{ unread: number }>(),
  ]);

  return {
    notifications: rows.results.map(toNotification),
    unreadCount: Number(unread?.unread ?? 0),
  };
});

const markReadInput = z.object({ notificationId: z.string().min(1).max(120) });

export const markAdminNotificationRead = createServerFn({ method: "POST" })
  .validator((input: unknown) => markReadInput.parse(input))
  .handler(async ({ data }) => {
    await requireAdmin();
    const db = await getNairaLeapD1();
    if (!db) return { ok: false };
    await db
      .prepare(
        `update admin_notifications
            set read_at = ?1
          where id = ?2 and read_at is null`,
      )
      .bind(new Date().toISOString(), data.notificationId)
      .run();
    return { ok: true };
  });

export const markAllAdminNotificationsRead = createServerFn({ method: "POST" }).handler(
  async () => {
    await requireAdmin();
    const db = await getNairaLeapD1();
    if (!db) return { ok: false };
    await db
      .prepare(`update admin_notifications set read_at = ?1 where read_at is null`)
      .bind(new Date().toISOString())
      .run();
    return { ok: true };
  },
);

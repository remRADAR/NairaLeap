import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { createAdminNotification } from "@/features/admin-notifications/server";
import { REQUEST_BLUEPRINT_MAP, type RequestBlueprint } from "@/features/request-blueprint-engine";
import { getMissingRequiredFields, resolveServiceRole } from "@/features/service-intake";
import type { ServiceId } from "@/features/services/serviceCatalog";
import {
  findD1ServiceRequestByIdempotency,
  getNairaLeapD1,
  insertD1ServiceRequest,
} from "@/lib/nairaleap-d1";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";

const submitServiceRequestSchema = z
  .object({
    serviceId: z.string().min(1),
    schemaVersion: z.string().min(1),
    payload: z.record(z.string(), z.unknown()).superRefine((payload, context) => {
      if (JSON.stringify(payload).length > 50_000) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Request details are too large.",
        });
      }
    }),
    idempotencyKey: z.string().uuid(),
  })
  .superRefine((input, context) => {
    if (!REQUEST_BLUEPRINT_MAP[input.serviceId]) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["serviceId"],
        message: "This service is not available.",
      });
    }
    if (input.schemaVersion !== `${input.serviceId}.v1`) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["schemaVersion"],
        message: "This request schema is not supported.",
      });
    }
    const role = input.payload.onboardingRole;
    if (role !== undefined && role !== "customer" && role !== "seller") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payload", "onboardingRole"],
        message: "This onboarding role is not supported.",
      });
    }
  });

export const submitServiceRequest = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitServiceRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const blueprint = REQUEST_BLUEPRINT_MAP[data.serviceId];
    if (!blueprint) {
      throw new Error("This service does not have a request blueprint yet.");
    }

    // Validate the same required set the guide shows the customer: the service blueprint
    // plus the role-specific questions for the onboarding role carried in the payload.
    const missingFields = getMissingRequiredFields(
      data.serviceId as ServiceId,
      data.payload,
      resolveServiceRole(data.payload.onboardingRole),
    );
    if (missingFields.length > 0) {
      throw new Error(`Please complete: ${missingFields.join(", ")}.`);
    }

    const supabase = getSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      throw new Error("You must be signed in to submit this request.");
    }

    const d1 = await getNairaLeapD1();
    if (d1) {
      const existingRequest = await findD1ServiceRequestByIdempotency(
        d1,
        authData.user.id,
        data.idempotencyKey,
      );

      if (existingRequest) return { request: existingRequest, alreadySubmitted: true };

      const now = new Date().toISOString();
      const request = await insertD1ServiceRequest(d1, {
        id: crypto.randomUUID(),
        user_id: authData.user.id,
        service_id: data.serviceId,
        schema_version: data.schemaVersion,
        status: "submitted",
        submitted_payload: data.payload as Json,
        idempotency_key: data.idempotencyKey,
        source: "portal",
        created_at: now,
        updated_at: now,
      });

      await recordServiceRequestNotification(d1, blueprint, request.id);

      return { request, alreadySubmitted: false };
    }

    const { data: existingRequest, error: existingError } = await supabase
      .from("service_requests")
      .select("id, status, created_at")
      .eq("user_id", authData.user.id)
      .eq("idempotency_key", data.idempotencyKey)
      .maybeSingle();

    if (existingError) {
      console.error(existingError);
      throw new Error("We could not check whether this request was already submitted.");
    }

    if (existingRequest) return { request: existingRequest, alreadySubmitted: true };

    const { data: request, error } = await supabase
      .from("service_requests")
      .insert({
        user_id: authData.user.id,
        service_id: data.serviceId,
        schema_version: data.schemaVersion,
        status: "submitted",
        submitted_payload: data.payload as Json,
        idempotency_key: data.idempotencyKey,
        source: "portal",
      })
      .select("id, service_id, schema_version, status, created_at")
      .single();

    if (error) {
      console.error(error);
      if (error.code === "23505") {
        const { data: duplicate } = await supabase
          .from("service_requests")
          .select("id, service_id, schema_version, status, created_at")
          .eq("user_id", authData.user.id)
          .eq("idempotency_key", data.idempotencyKey)
          .single();
        if (duplicate) return { request: duplicate, alreadySubmitted: true };
      }
      throw new Error("We could not submit your request. Please try again.");
    }

    // The D1 notification store may be unavailable even when the Supabase fallback persisted the
    // request; recordServiceRequestNotification treats a null binding as a no-op.
    await recordServiceRequestNotification(await getNairaLeapD1(), blueprint, request.id);

    return { request, alreadySubmitted: false };
  });

export type SubmitServiceRequestResult = Awaited<ReturnType<typeof submitServiceRequest>>;

export { submitServiceRequestSchema };

/**
 * Fire-and-forget notification after a request is durably stored. A notification failure must
 * never turn a persisted request into a false error, and the dedupe key inside
 * `createAdminNotification` makes a replayed persistence path a no-op. The description carries
 * only the service name — never request payload details.
 */
async function recordServiceRequestNotification(
  db: D1Database | null,
  blueprint: RequestBlueprint,
  requestId: string,
): Promise<void> {
  if (!db) return;
  try {
    await createAdminNotification(db, {
      source: "service_request",
      submissionId: requestId,
      title: "New service request",
      description: `A customer submitted a ${blueprint.outputTitle.toLowerCase()} through the service portal.`,
      link: "requests",
    });
  } catch (error) {
    console.error("Could not record the service request notification", error);
  }
}

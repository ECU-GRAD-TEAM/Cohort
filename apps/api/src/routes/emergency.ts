import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const AlertParams = z.object({ id: z.string().uuid() });
const IssueAlert = z.object({
  title: z.string().trim().min(3).max(180),
  body: z.string().trim().min(8).max(4000),
  severity: z.enum(["warning", "critical", "emergency"]).default("emergency"),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

type AlertRow = {
  id: string; title: string; body: string; severity: string; issued_at: Date;
  expires_at: Date | null; cancelled_at: Date | null; acknowledged_at: Date | null;
  delivered_at: Date | null;
};

export const emergencyRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/emergency-alerts", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<AlertRow[]>`select a.id,a.title,a.body,a.severity::text,a.issued_at,a.expires_at,a.cancelled_at,
      d.acknowledged_at,d.delivered_at
      from public.emergency_alert_deliveries d
      join public.emergency_alerts a on a.id=d.alert_id and a.tenant_id=d.tenant_id
      where d.user_id=${request.user.sub}::uuid and d.tenant_id=private.tenant_id()
      order by a.issued_at desc limit 100`;
  }));

  api.post("/emergency-alerts", { schema: { body: IssueAlert } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`select private.issue_emergency_alert(
      ${request.body.title},${request.body.body},${request.body.severity}::public.severity,
      ${request.body.expiresAt ? new Date(request.body.expiresAt) : null}::timestamptz
    )::text as id`;
    if (!rows[0]?.id) throw new ApiError(403, "forbidden", "You are not authorised to issue an emergency alert.");
    return { id: rows[0].id };
  }));

  api.patch("/emergency-alerts/:id/acknowledge", { schema: { params: AlertParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ alert_id: string; acknowledged_at: Date }[]>`update public.emergency_alert_deliveries
      set acknowledged_at=coalesce(acknowledged_at,now())
      where alert_id=${request.params.id}::uuid and user_id=${request.user.sub}::uuid
        and tenant_id=private.tenant_id()
      returning alert_id::text,acknowledged_at`;
    if (!rows[0]) throw new ApiError(404, "not_found", "This alert is not assigned to your account.");
    return rows[0];
  }));
};

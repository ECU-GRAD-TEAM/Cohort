import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ItemParams = z.object({ id: z.string().uuid() });
const CreateItem = z.object({
  kind: z.enum(["lost", "found"]),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(8).max(1500),
  category: z.string().trim().max(80).optional().nullable(),
  location: z.string().trim().min(2).max(180),
  occurredAt: z.string().datetime({ offset: true }).optional().nullable(),
}).strict();
const UpdateStatus = z.object({ status: z.enum(["claimed", "returned", "closed", "open"]) }).strict();

type ItemRow = {
  item_id: string; item_kind: string; title: string; description: string | null;
  category: string | null; building_name: string | null; location_text: string | null;
  occurred_at: Date | null; status: string; created_at: Date; reporter_id: string;
};

export const campusRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/campus/lost-found", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<ItemRow[]>`select li.id as item_id,li.kind::text as item_kind,li.title,li.description,
      li.category,b.name as building_name,li.location_text,li.occurred_at,li.status::text as status,
      li.created_at,li.reporter_id
      from public.lost_items li
      left join public.buildings b on b.id=li.building_id and b.tenant_id=li.tenant_id
      where li.tenant_id=private.tenant_id()
      order by case li.status when 'open' then 0 when 'claimed' then 1 else 2 end,li.created_at desc
      limit 200`;
  }));

  api.post("/campus/lost-found", { schema: { body: CreateItem } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`insert into public.lost_items
      (tenant_id,kind,title,description,category,location_text,occurred_at,reporter_id)
      values (private.tenant_id(),${request.body.kind}::public.lost_item_kind,${request.body.title},
        ${request.body.description},${request.body.category || null},${request.body.location},
        ${request.body.occurredAt ? new Date(request.body.occurredAt) : null},${request.user.sub}::uuid)
      returning id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You cannot submit a campus report.");
    return { id: rows[0].id };
  }));

  api.patch("/campus/lost-found/:id/status", { schema: { params: ItemParams, body: UpdateStatus } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`update public.lost_items
      set status=${request.body.status}::public.lost_item_status
      where id=${request.params.id}::uuid and tenant_id=private.tenant_id()
        and (reporter_id=${request.user.sub}::uuid or private.has_permission('campus.manage'))
      returning id,status::text`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The report was not found or you cannot update it.");
    return rows[0];
  }));
};

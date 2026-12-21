import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ItemParams = z.object({ id: z.string().uuid() });
const ClaimParams = z.object({ id: z.string().uuid(), claimId: z.string().uuid() });
const CreateClaim = z.object({ message: z.string().trim().min(8).max(1000) }).strict();
const UpdateClaim = z.object({ status: z.enum(["approved", "rejected", "withdrawn"]) }).strict();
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

  api.get("/campus/lost-found/:id/claims", { schema: { params: ItemParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<Array<{
      id: string; claimant_id: string; claimant_name: string | null; message: string;
      status: string; created_at: Date; reviewed_at: Date | null;
    }>>`
      select c.id::text,c.claimant_id::text,
        (select dn.display_name from public.directory_names(array[c.claimant_id]) dn limit 1) as claimant_name,
        c.message,c.status::text,c.created_at,c.reviewed_at
      from public.lost_item_claims c
      where c.item_id=${request.params.id}::uuid and c.tenant_id=private.tenant_id()
      order by c.created_at desc limit 100`;
    return { claims: rows };
  }));

  api.post("/campus/lost-found/:id/claims", { schema: { params: ItemParams, body: CreateClaim } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      with eligible_item as (
        select li.id from public.lost_items li
        where li.id=${request.params.id}::uuid and li.tenant_id=private.tenant_id()
          and li.kind='found' and li.status='open' and li.reporter_id<>${request.user.sub}::uuid
      )
      insert into public.lost_item_claims as existing (tenant_id,item_id,claimant_id,message)
      select private.tenant_id(),eligible_item.id,${request.user.sub}::uuid,${request.body.message}
      from eligible_item
      on conflict (item_id,claimant_id) do update
        set message=excluded.message,status='pending',reviewed_by=null,reviewed_at=null
        where public.lost_item_claims.status in ('rejected','withdrawn')
      returning id::text`;
    if (!rows[0]) throw new ApiError(409, "conflict", "This found item is not available for a new claim, or you already have an active claim.");
    return { id: rows[0].id };
  }));

  api.patch("/campus/lost-found/:id/claims/:claimId", { schema: { params: ClaimParams, body: UpdateClaim } }, async (request) => request.withDb(async (tx) => {
    const { status } = request.body;
    if (status === "withdrawn") {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        update public.lost_item_claims
        set status='withdrawn'
        where id=${request.params.claimId}::uuid and item_id=${request.params.id}::uuid
          and tenant_id=private.tenant_id() and claimant_id=${request.user.sub}::uuid and status='pending'
        returning id::text`;
      if (!rows[0]) throw new ApiError(404, "not_found", "Your pending claim could not be found.");
      return { id: rows[0].id, status: "withdrawn" };
    }

    const rows = await tx.$queryRaw<{ id: string; item_id: string }[]>`
      update public.lost_item_claims c
      set status=${status}::public.lost_item_claim_status,reviewed_by=${request.user.sub}::uuid,reviewed_at=now()
      from public.lost_items li
      where c.id=${request.params.claimId}::uuid and c.item_id=${request.params.id}::uuid
        and c.tenant_id=private.tenant_id() and c.status='pending'
        and li.id=c.item_id and li.tenant_id=c.tenant_id and li.status='open'
        and (li.reporter_id=${request.user.sub}::uuid or private.has_permission('campus.manage'))
      returning c.id::text,c.item_id::text`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The pending claim was not found or you cannot review it.");

    if (status === "approved") {
      const item = await tx.$queryRaw<{ id: string }[]>`
        update public.lost_items set status='claimed'
        where id=${rows[0].item_id}::uuid and tenant_id=private.tenant_id() and status='open'
          and (reporter_id=${request.user.sub}::uuid or private.has_permission('campus.manage'))
        returning id::text`;
      if (!item[0]) throw new ApiError(409, "conflict", "The found item is no longer available to claim.");
      await tx.$executeRaw`
        update public.lost_item_claims
        set status='rejected',reviewed_by=${request.user.sub}::uuid,reviewed_at=now()
        where item_id=${rows[0].item_id}::uuid and tenant_id=private.tenant_id()
          and status='pending' and id<>${rows[0].id}::uuid`;
    }
    return { id: rows[0].id, status };
  }));

};

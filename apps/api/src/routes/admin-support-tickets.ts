import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const TicketStatus = z.enum(["open", "in_progress", "waiting_on_requester", "escalated", "resolved", "closed"]);
const TicketPriority = z.enum(["low", "normal", "high", "urgent"]);
const UpdateTicketBody = z.object({
  status: TicketStatus.optional(), priority: TicketPriority.optional(),
  assigneeId: z.string().uuid().nullable().optional(), departmentId: z.string().uuid().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one ticket field to update.");
const CommentBody = z.object({ body: z.string().trim().min(1).max(4000), isInternal: z.boolean().default(true) }).strict();
const CreateSupportTicketBody = z.object({
  kind: z.enum(["problem", "complaint", "request", "it_support", "advising", "admission", "academic"]),
  category: z.string().trim().min(2).max(80),
  subject: z.string().trim().min(5).max(140),
  description: z.string().trim().min(10).max(4000),
}).strict();
const StudentReplyBody = z.object({ body: z.string().trim().min(1).max(4000) }).strict();

type TicketRow = {
  id: string; kind: string; category: string | null; subject: string; description: string;
  status: string; priority: string; requester_id: string; requester_name: string;
  assignee_id: string | null; assignee_name: string | null; department_id: string | null;
  department_name: string | null; sla_due_at: Date | null; first_response_at: Date | null;
  resolved_at: Date | null; escalation_level: number; created_at: Date; updated_at: Date;
  comments: Array<{ id: string; body: string; isInternal: boolean; createdAt: string; authorName: string }> | null;
};

async function requireSupportManager(tx: import("../db.ts").Tx) {
  const rows = await tx.$queryRaw<{ allowed: boolean; can_assign: boolean }[]>`
    select private.has_permission('support.manage') as allowed,
      private.has_permission('users.manage') as can_assign`;
  if (!rows[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage support tickets.");
  return { canAssign: rows[0].can_assign };
}

export const adminSupportTicketRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/support-tickets", async (request) => request.withDb(async (tx) => {
    const permissions = await requireSupportManager(tx);
    const rows = await tx.$queryRaw<TicketRow[]>`
      select t.id::text as id,t.kind::text as kind,t.category,t.subject,t.description,t.status::text as status,
        t.priority::text as priority,t.requester_id::text as requester_id,
        coalesce(requester.display_name,'Campus user') as requester_name,
        t.assignee_id::text as assignee_id,assignee.display_name as assignee_name,
        t.department_id::text as department_id,d.name as department_name,t.sla_due_at,t.first_response_at,
        t.resolved_at,t.escalation_level,t.created_at,t.updated_at,
        coalesce(comments.items,'[]'::jsonb) as comments
      from public.tickets t
      left join lateral (select display_name from public.directory_names(array[t.requester_id]) limit 1) requester on true
      left join lateral (select display_name from public.directory_names(array[t.assignee_id]) limit 1) assignee on true
      left join public.departments d on d.id=t.department_id and d.tenant_id=t.tenant_id
      left join lateral (
        select jsonb_agg(jsonb_build_object('id',tc.id::text,'body',tc.body,'isInternal',tc.is_internal,
          'createdAt',tc.created_at,'authorName',coalesce(author.display_name,'Staff')) order by tc.created_at) as items
        from public.ticket_comments tc
        left join lateral (select display_name from public.directory_names(array[tc.author_id]) limit 1) author on true
        where tc.ticket_id=t.id and tc.tenant_id=t.tenant_id
      ) comments on true
      where t.tenant_id=(select private.tenant_id()) and private.handles_ticket(t.id)
      order by case t.status when 'open' then 0 when 'escalated' then 1 when 'in_progress' then 2 else 3 end,
        t.sla_due_at asc nulls last,t.created_at desc limit 500`;

    let assignees: Array<{ id: string; name: string }> = [];
    if (permissions.canAssign) {
      const ids = await tx.$queryRaw<{ ids: string[] | null }[]>`
        select array_agg(u.id) as ids from public.users u
        where u.tenant_id=(select private.tenant_id()) and u.user_type='staff' and u.status='active'`;
      if (ids[0]?.ids?.length) {
        const names = await tx.$queryRaw<{ id: string; name: string }[]>`
          select user_id::text as id,display_name as name from public.directory_names(${ids[0].ids}::uuid[])
          order by display_name`;
        assignees = names.map((person) => ({ id: person.id, name: person.name }));
      }
    }

    return { tickets: rows.map((row) => ({
      id: row.id, kind: row.kind, category: row.category, subject: row.subject, description: row.description,
      status: row.status, priority: row.priority, requesterId: row.requester_id, requesterName: row.requester_name,
      assigneeId: row.assignee_id, assigneeName: row.assignee_name, departmentId: row.department_id,
      departmentName: row.department_name, slaDueAt: row.sla_due_at?.toISOString() ?? null,
      firstResponseAt: row.first_response_at?.toISOString() ?? null, resolvedAt: row.resolved_at?.toISOString() ?? null,
      escalationLevel: row.escalation_level, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
      comments: row.comments ?? [],
    })), assignees, canAssign: permissions.canAssign, truncated: rows.length === 500 };
  }));

  api.patch("/admin/support-tickets/:id", { schema: { params: IdParams, body: UpdateTicketBody } }, async (request) => request.withDb(async (tx) => {
    const permissions = await requireSupportManager(tx);
    if (request.body.assigneeId !== undefined) {
      if (request.body.assigneeId !== null && !permissions.canAssign) {
        throw new ApiError(403, "forbidden", "You need account-management permission to assign a staff owner.");
      }
      if (request.body.assigneeId) {
        const valid = await tx.$queryRaw<{ id: string }[]>`
          select id::text as id from public.users where id=${request.body.assigneeId}::uuid
            and tenant_id=(select private.tenant_id()) and user_type='staff' and status='active' limit 1`;
        if (!valid[0]) throw new ApiError(400, "invalid_request", "The assignee must be an active staff account in this university.");
      }
    }
    if (request.body.departmentId) {
      const valid = await tx.$queryRaw<{ id: string }[]>`
        select id::text as id from public.departments where id=${request.body.departmentId}::uuid
          and tenant_id=(select private.tenant_id()) limit 1`;
      if (!valid[0]) throw new ApiError(400, "invalid_request", "The department must belong to this university.");
    }
    const rows = await tx.$queryRaw<{ id: string; status: string; priority: string }[]>`
      update public.tickets t set
        status=case when ${request.body.status !== undefined} then ${request.body.status ?? null}::public.ticket_status else t.status end,
        priority=case when ${request.body.priority !== undefined} then ${request.body.priority ?? null}::public.ticket_priority else t.priority end,
        assignee_id=case when ${request.body.assigneeId !== undefined} then ${request.body.assigneeId ?? null}::uuid else t.assignee_id end,
        department_id=case when ${request.body.departmentId !== undefined} then ${request.body.departmentId ?? null}::uuid else t.department_id end,
        resolved_at=case when ${request.body.status === 'resolved' || request.body.status === 'closed'} then coalesce(t.resolved_at,now())
          when ${request.body.status !== undefined && request.body.status !== 'resolved' && request.body.status !== 'closed'} then null else t.resolved_at end
      where t.id=${request.params.id}::uuid and t.tenant_id=(select private.tenant_id()) and private.handles_ticket(t.id)
      returning t.id::text as id,t.status::text as status,t.priority::text as priority`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Ticket not found or outside your support scope.");
    return rows[0];
  }));

  api.post("/admin/support-tickets/:id/comments", { schema: { params: IdParams, body: CommentBody } }, async (request) => request.withDb(async (tx) => {
    await requireSupportManager(tx);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.ticket_comments(tenant_id,ticket_id,author_id,body,is_internal,attachments)
      select private.tenant_id(),t.id,auth.uid(),${request.body.body},${request.body.isInternal},'[]'::jsonb
      from public.tickets t where t.id=${request.params.id}::uuid and t.tenant_id=(select private.tenant_id())
        and private.handles_ticket(t.id)
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Ticket not found or outside your support scope.");
    if (!request.body.isInternal) {
      await tx.$executeRaw`update public.tickets set first_response_at=coalesce(first_response_at,now())
        where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())`;
    }
    return { id: rows[0].id };
  }));

  api.get("/me/support-tickets", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; kind: string; category: string | null; subject: string; description: string;
      status: string; priority: string; created_at: Date; updated_at: Date; first_response_at: Date | null; resolved_at: Date | null }>>`
      select id::text as id,kind::text as kind,category,subject,description,status::text as status,priority::text as priority,
        created_at,updated_at,first_response_at,resolved_at
      from public.tickets where tenant_id=(select private.tenant_id()) and requester_id=${request.user.sub}::uuid
      order by created_at desc limit 200`;
    return { tickets: rows.map((ticket) => ({ ...ticket,
      created_at: ticket.created_at.toISOString(), updated_at: ticket.updated_at.toISOString(),
      first_response_at: ticket.first_response_at?.toISOString() ?? null, resolved_at: ticket.resolved_at?.toISOString() ?? null,
    })) };
  }));

  api.get("/me/support-tickets/:id/comments", { schema: { params: IdParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; author_id: string; body: string; created_at: Date }>>`
      select tc.id::text as id,tc.author_id::text as author_id,tc.body,tc.created_at
      from public.ticket_comments tc
      where tc.ticket_id=${request.params.id}::uuid and tc.tenant_id=(select private.tenant_id())
        and tc.is_internal=false and private.requested_ticket(tc.ticket_id)
      order by tc.created_at asc limit 500`;
    return { comments: rows.map((comment) => ({ ...comment, created_at: comment.created_at.toISOString() })) };
  }));

  api.post("/me/support-tickets", { schema: { body: CreateSupportTicketBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.tickets(tenant_id,kind,category,subject,description,status,priority,requester_id,escalation_level)
      values ((select private.tenant_id()),${request.body.kind}::public.ticket_kind,${request.body.category},
        ${request.body.subject},${request.body.description},'open','normal',${request.user.sub}::uuid,0)
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You cannot submit a support request.");
    return { id: rows[0].id };
  }));

  api.post("/me/support-tickets/:id/comments", { schema: { params: IdParams, body: StudentReplyBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.ticket_comments(tenant_id,ticket_id,author_id,body,is_internal,attachments)
      select (select private.tenant_id()),t.id,${request.user.sub}::uuid,${request.body.body},false,'[]'::jsonb
      from public.tickets t where t.id=${request.params.id}::uuid and t.tenant_id=(select private.tenant_id())
        and t.requester_id=${request.user.sub}::uuid and private.requested_ticket(t.id)
        and t.status not in ('resolved','closed')
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(409, "conflict", "This request is closed or is not available to your account.");
    return { id: rows[0].id };
  }));
};

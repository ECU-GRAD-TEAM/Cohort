import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const PetitionType = z.enum(["course_overload", "grade_review", "attendance_excuse", "profile_correction"]);
const PetitionStatus = z.enum(["under_review", "needs_information", "approved", "rejected", "withdrawn"]);
const CreatePetitionBody = z.object({ type: PetitionType, detail: z.string().trim().min(10).max(4000) }).strict();
const UpdatePetitionBody = z.object({
  status: PetitionStatus.optional(), resolutionNote: z.string().trim().max(2000).nullable().optional(),
  assignedTo: z.string().uuid().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one petition field to update.");
const NoteBody = z.object({ body: z.string().trim().min(1).max(4000) }).strict();

type PetitionRow = {
  id: string; student_id: string; student_name: string; student_reference: string | null; petition_type: string;
  detail: string; status: string; assigned_to: string | null; assignee_name: string | null;
  resolution_note: string | null; created_at: Date; updated_at: Date; resolved_at: Date | null;
  notes: Array<{ id: string; body: string; authorName: string; createdAt: string }> | null;
};

async function requirePetitionManager(tx: import("../db.ts").Tx) {
  const rows = await tx.$queryRaw<{ allowed: boolean; can_assign: boolean }[]>`
    select private.has_permission('academic.manage') as allowed,private.has_permission('users.manage') as can_assign`;
  if (!rows[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to review academic petitions.");
  return { canAssign: rows[0].can_assign };
}

export const academicPetitionRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/me/petitions", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; petition_type: string; detail: string; status: string;
      resolution_note: string | null; created_at: Date; updated_at: Date; resolved_at: Date | null }>>`
      select id::text as id,petition_type,detail,status,resolution_note,created_at,updated_at,resolved_at
      from public.academic_petitions where tenant_id=(select private.tenant_id()) and student_id=${request.user.sub}::uuid
      order by created_at desc limit 100`;
    return { petitions: rows.map((row) => ({ ...row,
      created_at: row.created_at.toISOString(), updated_at: row.updated_at.toISOString(),
      resolved_at: row.resolved_at?.toISOString() ?? null,
    })) };
  }));

  api.post("/me/petitions", { schema: { body: CreatePetitionBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.academic_petitions(tenant_id,student_id,petition_type,detail,status)
      values ((select private.tenant_id()),${request.user.sub}::uuid,${request.body.type},${request.body.detail},'submitted')
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You cannot submit an academic petition.");
    return { id: rows[0].id };
  }));

  api.get("/admin/petitions", async (request) => request.withDb(async (tx) => {
    const permissions = await requirePetitionManager(tx);
    const rows = await tx.$queryRaw<PetitionRow[]>`
      select p.id::text as id,p.student_id::text as student_id,
        coalesce(student.display_name,'Student') as student_name,null::text as student_reference,
        p.petition_type,p.detail,p.status,p.assigned_to::text as assigned_to,assignee.display_name as assignee_name,
        p.resolution_note,p.created_at,p.updated_at,p.resolved_at,
        coalesce(notes.items,'[]'::jsonb) as notes
      from public.academic_petitions p
      left join lateral (select display_name from public.directory_names(array[p.student_id]) limit 1) student on true
      left join lateral (select display_name from public.directory_names(array[p.assigned_to]) limit 1) assignee on true
      left join lateral (
        select jsonb_agg(jsonb_build_object('id',n.id::text,'body',n.body,'authorName',coalesce(author.display_name,'Staff'),
          'createdAt',n.created_at) order by n.created_at) as items
        from public.academic_petition_notes n
        left join lateral (select display_name from public.directory_names(array[n.author_id]) limit 1) author on true
        where n.petition_id=p.id and n.tenant_id=p.tenant_id
      ) notes on true
      where p.tenant_id=(select private.tenant_id())
      order by case p.status when 'submitted' then 0 when 'under_review' then 1 when 'needs_information' then 2 else 3 end,
        p.created_at desc limit 500`;
    let assignees: Array<{ id: string; name: string }> = [];
    if (permissions.canAssign) {
      const ids = await tx.$queryRaw<{ ids: string[] | null }[]>`
        select array_agg(id) as ids from public.users where tenant_id=(select private.tenant_id())
          and user_type='staff' and status='active'`;
      if (ids[0]?.ids?.length) {
        const names = await tx.$queryRaw<{ id: string; name: string }[]>`
          select user_id::text as id,display_name as name from public.directory_names(${ids[0].ids}::uuid[]) order by display_name`;
        assignees = names.map((person) => ({ id: person.id, name: person.name }));
      }
    }
    return { petitions: rows.map((row) => ({
      id: row.id, studentId: row.student_id, student: row.student_name, studentReference: row.student_reference,
      type: row.petition_type, detail: row.detail, status: row.status, assignedTo: row.assigned_to,
      assigneeName: row.assignee_name, resolutionNote: row.resolution_note,
      date: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
      resolvedAt: row.resolved_at?.toISOString() ?? null, notes: row.notes ?? [],
    })), assignees, canAssign: permissions.canAssign, truncated: rows.length === 500 };
  }));

  api.patch("/admin/petitions/:id", { schema: { params: IdParams, body: UpdatePetitionBody } }, async (request) => request.withDb(async (tx) => {
    const permissions = await requirePetitionManager(tx);
    if (request.body.assignedTo !== undefined) {
      if (request.body.assignedTo !== null && !permissions.canAssign) throw new ApiError(403, "forbidden", "You need account-management permission to assign a petition.");
      if (request.body.assignedTo) {
        const valid = await tx.$queryRaw<{ id: string }[]>`
          select id::text as id from public.users where id=${request.body.assignedTo}::uuid
            and tenant_id=(select private.tenant_id()) and user_type='staff' and status='active' limit 1`;
        if (!valid[0]) throw new ApiError(400, "invalid_request", "The assignee must be an active staff account in this university.");
      }
    }
    const terminal = request.body.status !== undefined && ["approved", "rejected", "withdrawn"].includes(request.body.status);
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      update public.academic_petitions p set
        status=case when ${request.body.status !== undefined} then ${request.body.status ?? null} else p.status end,
        resolution_note=case when ${request.body.resolutionNote !== undefined} then ${request.body.resolutionNote ?? null} else p.resolution_note end,
        assigned_to=case when ${request.body.assignedTo !== undefined} then ${request.body.assignedTo ?? null}::uuid else p.assigned_to end,
        resolved_at=case when ${terminal} then coalesce(p.resolved_at,now())
          when ${request.body.status !== undefined && !terminal} then null else p.resolved_at end,
        updated_at=now()
      where p.id=${request.params.id}::uuid and p.tenant_id=(select private.tenant_id())
        and (${request.body.status === undefined} or p.status not in ('approved','rejected','withdrawn'))
      returning p.id::text as id,p.status`;
    if (!rows[0]) throw new ApiError(409, "conflict", "Petition was not found or its review is already final.");
    return rows[0];
  }));

  api.post("/admin/petitions/:id/notes", { schema: { params: IdParams, body: NoteBody } }, async (request) => request.withDb(async (tx) => {
    await requirePetitionManager(tx);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.academic_petition_notes(tenant_id,petition_id,author_id,body)
      select (select private.tenant_id()),p.id,${request.user.sub}::uuid,${request.body.body}
      from public.academic_petitions p where p.id=${request.params.id}::uuid
        and p.tenant_id=(select private.tenant_id()) returning id::text as id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Petition not found.");
    return { id: rows[0].id };
  }));
};

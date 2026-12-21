import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const StatusBody = z.object({ status: z.enum(["dropped", "withdrawn"]) }).strict();

type EnrollmentRow = {
  id: string; student_id: string; student_name: string; institutional_id: string | null;
  course_code: string | null; course_title: string | null; term_name: string | null; status: string;
  credit_hours: number | null; enrolled_at: Date; waitlist_position: number | null;
  section_codes: string[];
};

async function requireEnrollmentManager(tx: import("../db.ts").Tx) {
  const rows = await tx.$queryRaw<{ allowed: boolean }[]>`
    select exists (select 1 from public.course_offerings o
      where o.tenant_id=(select private.tenant_id())
        and private.has_permission_for_offering('enrollment.manage',o.id)) as allowed`;
  if (!rows[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage enrolments.");
}

export const adminEnrollmentRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/enrollments", async (request) => request.withDb(async (tx) => {
    await requireEnrollmentManager(tx);
    const rows = await tx.$queryRaw<EnrollmentRow[]>`
      select e.id::text as id,e.student_id::text as student_id,
        coalesce(nullif(p.display_name,''),u.institutional_id,'Student') as student_name,
        u.institutional_id,c.code as course_code,c.title as course_title,t.name as term_name,
        e.status::text as status,e.credit_hours_attempted::float8 as credit_hours,e.enrolled_at,e.waitlist_position,
        coalesce((select array_agg(distinct s.code order by s.code)
          from public.student_meetings sm
          join public.section_meetings m on m.id=sm.meeting_id and m.tenant_id=sm.tenant_id
          join public.sections s on s.id=m.section_id and s.tenant_id=m.tenant_id
          where sm.enrollment_id=e.id and sm.tenant_id=e.tenant_id),'{}'::text[]) as section_codes
      from public.enrollments e
      join public.users u on u.id=e.student_id and u.tenant_id=e.tenant_id
      left join public.user_profiles p on p.user_id=u.id and p.tenant_id=u.tenant_id
      left join public.course_offerings o on o.id=e.offering_id and o.tenant_id=e.tenant_id
      left join public.courses c on c.id=coalesce(o.course_id,e.course_id) and c.tenant_id=e.tenant_id
      left join public.terms t on t.id=coalesce(o.term_id,e.term_id) and t.tenant_id=e.tenant_id
      where e.tenant_id=(select private.tenant_id())
        and private.has_permission_for_offering('enrollment.manage',e.offering_id)
      order by e.enrolled_at desc,e.id desc limit 500`;
    return { enrollments: rows.map((row) => ({
      id: row.id, studentId: row.student_id, studentName: row.student_name, institutionalId: row.institutional_id,
      courseCode: row.course_code, courseTitle: row.course_title, term: row.term_name,
      status: row.status, creditHours: row.credit_hours, enrolledAt: row.enrolled_at.toISOString(),
      waitlistPosition: row.waitlist_position, sections: row.section_codes,
    })), truncated: rows.length === 500 };
  }));

  api.patch("/admin/enrollments/:id", { schema: { params: IdParams, body: StatusBody } }, async (request) => request.withDb(async (tx) => {
    await requireEnrollmentManager(tx);
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      update public.enrollments e set status=${request.body.status}::public.enrollment_status,status_changed_at=now()
      where e.id=${request.params.id}::uuid and e.tenant_id=(select private.tenant_id())
        and e.status='enrolled'
        and private.has_permission_for_offering('enrollment.manage',e.offering_id)
      returning e.id::text as id,e.status::text as status`;
    if (!rows[0]) throw new ApiError(409, "conflict", "Enrolment was not found, is outside your permitted scope, or is no longer active.");
    if (request.body.status === "dropped" || request.body.status === "withdrawn") {
      await tx.$executeRaw`delete from public.student_meetings where enrollment_id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())`;
    }
    return { id: rows[0].id, status: rows[0].status };
  }));
};

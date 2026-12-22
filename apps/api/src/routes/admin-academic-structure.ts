import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { Tx } from "../db.ts";

const FacultyBody = z.object({ code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(120) }).strict();
const DepartmentBody = z.object({ code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(120), facultyId: z.string().uuid() }).strict();
const CourseBody = z.object({ code: z.string().trim().min(2).max(30), title: z.string().trim().min(2).max(180), description: z.string().max(4000).nullable().optional(), creditHours: z.number().min(0).max(99), level: z.number().int().min(1).max(20).nullable().optional(), departmentId: z.string().uuid().nullable().optional(), facultyId: z.string().uuid().nullable().optional() }).strict().refine((value) => Boolean(value.departmentId) !== Boolean(value.facultyId), { message: 'Select exactly one department or faculty owner.' });
const IdParams = z.object({ id: z.string().uuid() });

async function requireAcademicManager(tx: Tx) {
  const rows = await tx.$queryRaw<Array<{ allowed: boolean }>>`select (
    private.has_permission('academic.manage')
    or exists (select 1 from public.faculties f where f.tenant_id=(select private.tenant_id()) and private.has_permission('academic.manage','faculty',f.id))
    or exists (select 1 from public.departments d where d.tenant_id=(select private.tenant_id()) and private.has_permission('academic.manage','department',d.id))
  ) as allowed`;
  if (!rows[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage the academic catalogue.");
}

export const adminAcademicStructureRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/academic-structure", async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const faculties = await tx.$queryRaw<Array<{ id: string; code: string; name: string }>>`
      select id,code,name from public.faculties
      where tenant_id=(select private.tenant_id()) order by name`;
    const courses = await tx.$queryRaw<Array<{ id: string; code: string; title: string; description: string | null; credit_hours: number; level: number | null; department_id: string | null; faculty_id: string | null; owner_name: string; is_active: boolean; capacity: number; enrolled: number }>>`
      select c.id,c.code,c.title,c.description,c.credit_hours::float8 as credit_hours,c.level,c.department_id,c.faculty_id,
        coalesce(d.name,f.name) as owner_name,c.is_active,
        coalesce((select sum(per_offering.capacity)::int from (
          select o.id,min(section_capacity.total_capacity)::int as capacity
          from public.course_offerings o
          join (
            select offering_id,kind,sum(capacity)::int as total_capacity
            from public.sections where tenant_id=(select private.tenant_id()) and capacity is not null
            group by offering_id,kind
          ) section_capacity on section_capacity.offering_id=o.id
          join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id and t.status in ('registration','in_progress')
          where o.course_id=c.id and o.tenant_id=c.tenant_id and o.status<>'archived' group by o.id
        ) per_offering),0) as capacity,
        coalesce((select count(*)::int from public.enrollments e
          join public.course_offerings o on o.id=e.offering_id and o.tenant_id=e.tenant_id
          join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id and t.status in ('registration','in_progress')
          where o.course_id=c.id and o.status<>'archived' and e.tenant_id=c.tenant_id and e.status='enrolled'),0) as enrolled
      from public.courses c
      left join public.departments d on d.id=c.department_id and d.tenant_id=c.tenant_id
      left join public.faculties f on f.id=c.faculty_id and f.tenant_id=c.tenant_id
      where c.tenant_id=(select private.tenant_id()) order by c.code`;
    const departments = await tx.$queryRaw<Array<{ id: string; code: string; name: string; faculty_id: string; faculty_name: string; active_courses: number; student_count: number }>>`
      select d.id,d.code,d.name,d.faculty_id,f.name as faculty_name,
        (select count(*)::int from public.courses c where c.department_id=d.id and c.tenant_id=d.tenant_id and c.is_active) as active_courses,
        (select count(distinct e.student_id)::int from public.enrollments e
          join public.course_offerings o on o.id=e.offering_id and o.tenant_id=e.tenant_id
          join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
          where c.department_id=d.id and e.tenant_id=d.tenant_id and e.status in ('enrolled','completed')) as student_count
      from public.departments d join public.faculties f on f.id=d.faculty_id and f.tenant_id=d.tenant_id
      where d.tenant_id=(select private.tenant_id()) order by f.name,d.name`;
    return {
      faculties: faculties.map((f) => ({ id: f.id, code: f.code, name: f.name })),
      courses: courses.map((c) => ({ id: c.id, code: c.code, title: c.title, description: c.description, creditHours: c.credit_hours, level: c.level, departmentId: c.department_id, facultyId: c.faculty_id, owner: c.owner_name, active: c.is_active, capacity: c.capacity, enrolled: c.enrolled })),
      departments: departments.map((d) => ({ id: d.id, code: d.code, name: d.name, facultyId: d.faculty_id, faculty: d.faculty_name, activeCourses: d.active_courses, studentCount: d.student_count, status: "Active" })),
    };
  }));

  api.post("/admin/faculties", { schema: { body: FacultyBody } }, async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{ id: string; code: string; name: string }>>`
      insert into public.faculties(tenant_id,code,name)
      values ((select private.tenant_id()),upper(${request.body.code}),${request.body.name})
      returning id,code,name`;
    if (!rows[0]) throw new ApiError(500, "internal", "Could not create faculty.");
    return rows[0];
  }));

  api.patch("/admin/faculties/:id", { schema: { params: IdParams, body: FacultyBody } }, async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{ id: string; code: string; name: string }>>`
      update public.faculties set code=upper(${request.body.code}),name=${request.body.name}
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())
      returning id,code,name`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Faculty not found.");
    return rows[0];
  }));

  api.post("/admin/departments", { schema: { body: DepartmentBody } }, async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{ id: string; code: string; name: string; faculty_id: string }>>`
      insert into public.departments(tenant_id,faculty_id,code,name)
      select private.tenant_id(),f.id,upper(${request.body.code}),${request.body.name}
      from public.faculties f where f.id=${request.body.facultyId}::uuid and f.tenant_id=(select private.tenant_id())
      returning id,code,name,faculty_id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Faculty not found in this university.");
    return { id: rows[0].id, code: rows[0].code, name: rows[0].name, facultyId: rows[0].faculty_id };
  }));

  api.patch("/admin/departments/:id", { schema: { params: IdParams, body: DepartmentBody } }, async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{ id: string; code: string; name: string; faculty_id: string }>>`
      update public.departments d set code=upper(${request.body.code}),name=${request.body.name},faculty_id=f.id
      from public.faculties f
      where d.id=${request.params.id}::uuid and d.tenant_id=(select private.tenant_id())
        and f.id=${request.body.facultyId}::uuid and f.tenant_id=d.tenant_id
      returning d.id,d.code,d.name,d.faculty_id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Department or faculty not found in this university.");
    return { id: rows[0].id, code: rows[0].code, name: rows[0].name, facultyId: rows[0].faculty_id };
  }));

  api.post("/admin/courses", { schema: { body: CourseBody } }, async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{ id: string; code: string; title: string }>>`
      insert into public.courses(tenant_id,department_id,faculty_id,code,title,description,credit_hours,level)
      select private.tenant_id(),d.id,f.id,upper(${request.body.code}),${request.body.title},${request.body.description ?? null},${request.body.creditHours},${request.body.level ?? null}
      from (select ${request.body.departmentId ?? null}::uuid as department_id,${request.body.facultyId ?? null}::uuid as faculty_id) owner
      left join public.departments d on d.id=owner.department_id and d.tenant_id=(select private.tenant_id())
      left join public.faculties f on f.id=owner.faculty_id and f.tenant_id=(select private.tenant_id())
      where (owner.department_id is null or d.id is not null) and (owner.faculty_id is null or f.id is not null)
      returning id,code,title`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The selected department or faculty was not found in this university.");
    return rows[0];
  }));

  api.patch("/admin/courses/:id", { schema: { params: IdParams, body: CourseBody } }, async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{ id: string; code: string; title: string }>>`
      update public.courses c set code=upper(${request.body.code}),title=${request.body.title},description=${request.body.description ?? null},
        credit_hours=${request.body.creditHours},level=${request.body.level ?? null},department_id=d.id,faculty_id=f.id
      from (select ${request.body.departmentId ?? null}::uuid as department_id,${request.body.facultyId ?? null}::uuid as faculty_id) owner
      left join public.departments d on d.id=owner.department_id and d.tenant_id=(select private.tenant_id())
      left join public.faculties f on f.id=owner.faculty_id and f.tenant_id=(select private.tenant_id())
      where c.id=${request.params.id}::uuid and c.tenant_id=(select private.tenant_id())
        and (owner.department_id is null or d.id is not null) and (owner.faculty_id is null or f.id is not null)
      returning c.id,c.code,c.title`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Course or academic owner not found in this university.");
    return rows[0];
  }));

  api.get("/admin/schedule", async (request) => request.withDb(async (tx) => {
    await requireAcademicManager(tx);
    const rows = await tx.$queryRaw<Array<{
      id: string; day_of_week: number; starts_at: string; ends_at: string; meeting_type: string;
      section_code: string; section_kind: string; course_code: string; course_title: string;
      term_name: string; room_code: string | null; room_name: string | null;
      building_name: string | null; instructor_name: string | null;
    }>>`
      select sm.id::text as id,sm.day_of_week,sm.starts_at::text as starts_at,sm.ends_at::text as ends_at,
        sm.meeting_type,s.code as section_code,s.kind::text as section_kind,c.code as course_code,c.title as course_title,
        t.name as term_name,r.code as room_code,r.name as room_name,b.name as building_name,
        instructor.display_name as instructor_name
      from public.section_meetings sm
      join public.sections s on s.id=sm.section_id and s.tenant_id=sm.tenant_id and s.offering_id=sm.offering_id
      join public.course_offerings o on o.id=sm.offering_id and o.tenant_id=sm.tenant_id
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
      left join public.rooms r on r.id=sm.room_id and r.tenant_id=sm.tenant_id
      left join public.buildings b on b.id=r.building_id and b.tenant_id=r.tenant_id
      left join lateral (select display_name from public.directory_names(array[o.coordinator_id]) limit 1) instructor on true
      where sm.tenant_id=(select private.tenant_id())
      order by sm.day_of_week,sm.starts_at,c.code,s.code limit 2000`;
    return { schedule: rows.map((row) => ({
      id: row.id, dayOfWeek: row.day_of_week, start: row.starts_at.slice(0, 5), end: row.ends_at.slice(0, 5),
      type: row.meeting_type, section: row.section_code, sectionKind: row.section_kind,
      courseCode: row.course_code, courseName: row.course_title, term: row.term_name,
      room: row.room_code, location: [row.building_name, row.room_name || row.room_code].filter(Boolean).join(' ? ') || 'Room not assigned',
      instructor: row.instructor_name || 'Unassigned',
    })), truncated: rows.length === 2000 };
  }));

};

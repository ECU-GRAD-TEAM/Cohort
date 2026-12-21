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
    const courses = await tx.$queryRaw<Array<{ id: string; code: string; title: string; description: string | null; credit_hours: number; level: number | null; department_id: string | null; faculty_id: string | null; owner_name: string; is_active: boolean }>>`
      select c.id,c.code,c.title,c.description,c.credit_hours::float8 as credit_hours,c.level,c.department_id,c.faculty_id,
        coalesce(d.name,f.name) as owner_name,c.is_active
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
      courses: courses.map((c) => ({ id: c.id, code: c.code, title: c.title, description: c.description, creditHours: c.credit_hours, level: c.level, departmentId: c.department_id, facultyId: c.faculty_id, owner: c.owner_name, active: c.is_active })),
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
};

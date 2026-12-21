import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const SearchQuery = z.object({ q: z.string().trim().max(120).default(""), category: z.enum(["All", "Student", "Academic Staff", "Administrator", "Courses", "Locations"]).default("All") }).strict();

type PersonRow = { user_id: string; user_type: string; display_name: string; title: string | null; email: string | null; office_location: string | null; role_keys: string[] };
type CourseRow = { id: string; code: string; title: string; department: string | null; credit_hours: number; offering_id: string };
type RoomRow = { id: string; code: string; name: string; building: string; building_id: string; floor: number | null; room_type: string };

export const analyticsSearchRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/search", { schema: { querystring: SearchQuery } }, async (request) => request.withDb(async (tx) => {
    const { q, category } = request.query;
    const needle = q || null;
    const people: PersonRow[] = ["All", "Student", "Academic Staff", "Administrator"].includes(category)
      ? await tx.$queryRaw<PersonRow[]>`
          select d.user_id,d.user_type::text,d.display_name,d.title,d.email,d.office_location,
            coalesce((select array_agg(r.key) from public.user_roles ur join public.roles r on r.id=ur.role_id and r.tenant_id=ur.tenant_id
              where ur.user_id=d.user_id and ur.status='active' and ur.assignment_status='active' and ur.revoked_at is null
                and ur.starts_at<=now() and (ur.ends_at is null or ur.ends_at>now())),array[]::text[]) as role_keys
          from public.directory_search(null,200) d
          where (${needle}::text is null or d.display_name ilike '%'||${needle}||'%' or coalesce(d.email,'') ilike '%'||${needle}||'%')
            and (${category === "All"} or
            (${category === "Student"} and d.user_type::text='non_staff') or
            (${category === "Administrator"} and 'it_officer'=any(coalesce((select array_agg(r.key) from public.user_roles ur join public.roles r on r.id=ur.role_id and r.tenant_id=ur.tenant_id where ur.user_id=d.user_id and ur.status='active' and ur.assignment_status='active' and ur.revoked_at is null),array[]::text[]))) or
            (${category === "Academic Staff"} and d.user_type::text='staff' and not ('it_officer'=any(coalesce((select array_agg(r.key) from public.user_roles ur join public.roles r on r.id=ur.role_id and r.tenant_id=ur.tenant_id where ur.user_id=d.user_id and ur.status='active' and ur.assignment_status='active' and ur.revoked_at is null),array[]::text[])))))
          order by d.display_name limit 100`
      : [];
    const courses: CourseRow[] = ["All", "Courses"].includes(category)
      ? await tx.$queryRaw<CourseRow[]>`
          select c.id::text as id,c.code,c.title,d.name as department,c.credit_hours::float8 as credit_hours,
            (select o.id::text from public.course_offerings o where o.course_id=c.id and o.tenant_id=c.tenant_id order by o.created_at desc limit 1) as offering_id
          from public.courses c
          left join public.departments d on d.id=c.department_id and d.tenant_id=c.tenant_id
          where c.tenant_id=(select private.tenant_id()) and c.is_active
            and (${needle}::text is null or c.code ilike '%'||${needle}||'%' or c.title ilike '%'||${needle}||'%' or coalesce(d.name,'') ilike '%'||${needle}||'%')
          order by c.code limit 100`
      : [];
    const locations: RoomRow[] = ["All", "Locations"].includes(category)
      ? await tx.$queryRaw<RoomRow[]>`
          select r.id::text as id,r.code,r.name,b.name as building,b.id::text as building_id,r.floor,r.room_type::text as room_type
          from public.rooms r join public.buildings b on b.id=r.building_id and b.tenant_id=r.tenant_id
          where r.tenant_id=(select private.tenant_id())
            and (${needle}::text is null or r.code ilike '%'||${needle}||'%' or r.name ilike '%'||${needle}||'%' or b.name ilike '%'||${needle}||'%')
          order by b.name,r.code limit 100`
      : [];
    return {
      people: people.map((p) => ({ id: p.user_id, category: p.user_type === "non_staff" ? "Student" : p.role_keys.includes('it_officer') ? "Administrator" : "Academic Staff", name: p.display_name, title: p.title, email: p.email, room: p.office_location })),
      courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.title, department: c.department, credits: c.credit_hours, offeringId: c.offering_id })),
      locations: locations.map((r) => ({ id: r.id, code: r.code, name: r.name, building: r.building, buildingId: r.building_id, floor: r.floor, category: r.room_type })),
    };
  }));

  api.get("/analytics", async (request) => request.withDb(async (tx) => {
    const access = await tx.$queryRaw<{ user_type: string; institutional: boolean; academic: boolean }[]>`
      select u.user_type::text,
        private.has_permission('users.manage') as institutional,
        private.has_permission('academic.manage') as academic
      from public.users u where u.id=${request.user.sub}::uuid and u.tenant_id=(select private.tenant_id())`;
    const me = access[0];
    if (!me) throw new ApiError(403,"forbidden","Your university account could not be resolved.");

    if (me.user_type === "non_staff") {
      const gpa = await tx.$queryRaw<Array<{ term: string; term_gpa: number | null; cumulative_gpa: number | null; credits: number }>>`
        select term_name as term,term_gpa::float8 as term_gpa,cumulative_gpa::float8 as cumulative_gpa,cumulative_credits_earned::float8 as credits
        from public.student_gpa where student_id=${request.user.sub}::uuid
        order by academic_year_code,term_sequence`;
      const overview = await tx.$queryRaw<Array<{ attendance: number | null; total_sessions: number; attended_sessions: number }>>`
        select case when sum(total_sessions-excused_sessions)>0 then round(100.0*sum(attended_sessions)/sum(total_sessions-excused_sessions),1)::float8 end as attendance,
          coalesce(sum(total_sessions),0)::int as total_sessions,coalesce(sum(attended_sessions),0)::int as attended_sessions
        from public.student_attendance_summary where student_id=${request.user.sub}::uuid`;
      const courses = await tx.$queryRaw<Array<{ id: string; code: string; title: string; credits: number; grade: number | null; attendance: number | null }>>`
        select sc.course_id::text as id,sc.course_code as code,sc.course_title as title,sc.credit_hours::float8 as credits,
          sc.final_percentage::float8 as grade,att.attendance_percentage::float8 as attendance
        from public.student_courses sc left join public.student_attendance_summary att
          on att.student_id=sc.student_id and att.course_id=sc.course_id and att.term_id=sc.term_id
        where sc.student_id=${request.user.sub}::uuid and sc.enrollment_status in ('enrolled','completed')
        order by sc.term_code desc,sc.course_code`;
      const degree = await tx.$queryRaw<Array<{ completed: number; required: number }>>`
        select coalesce(completed_credits,0)::float8 as completed,coalesce(total_required_credits,0)::float8 as required
        from public.student_degree_progress where student_id=${request.user.sub}::uuid limit 1`;
      return { role: "Student", gpa, attendance: overview[0] ?? { attendance: null,total_sessions: 0,attended_sessions: 0 }, courses, degree: degree[0] ?? null };
    }

    if (me.user_type === "staff" && !me.institutional) {
      const sections = await tx.$queryRaw<Array<{ id: string; section: string; course_code: string; course_title: string; enrolled: number; capacity: number; average_grade: number | null; attendance: number | null }>>`
        select s.id::text as id,s.code as section,c.code as course_code,c.title as course_title,s.capacity,
          count(distinct e.student_id)::int as enrolled,
          round(avg(e.final_percentage)::numeric,1)::float8 as average_grade,
          (select round(100.0*count(*) filter(where ar.status in ('present','late'))/nullif(count(*),0),1)::float8
           from public.attendance_sessions ats join public.attendance_records ar on ar.session_id=ats.id and ar.tenant_id=ats.tenant_id
           where ats.section_id=s.id and ats.tenant_id=s.tenant_id) as attendance
        from public.section_instructors si join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
        join public.course_offerings o on o.id=s.offering_id and o.tenant_id=s.tenant_id
        join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
        left join public.enrollments e on e.offering_id=o.id and e.tenant_id=o.tenant_id and e.status in ('enrolled','completed')
        where si.user_id=${request.user.sub}::uuid and si.tenant_id=(select private.tenant_id())
        group by s.id,s.code,s.capacity,c.code,c.title order by c.code,s.code`;
      return { role: "Academic Staff", sections };
    }

    if (!me.institutional) throw new ApiError(403,"forbidden","You do not have permission to view institutional analytics.");
    const totals = await tx.$queryRaw<Array<{ students: number; staff: number; courses: number; enrolled: number; capacity: number; average_grade: number | null; attendance: number | null; at_risk_students: number }>>`
      select (select count(*)::int from public.users where tenant_id=(select private.tenant_id()) and user_type='non_staff' and status='active') as students,
        (select count(*)::int from public.users where tenant_id=(select private.tenant_id()) and user_type='staff' and status='active') as staff,
        (select count(*)::int from public.courses where tenant_id=(select private.tenant_id()) and is_active) as courses,
        (select count(*)::int from public.enrollments e join public.course_offerings o on o.id=e.offering_id and o.tenant_id=e.tenant_id where e.tenant_id=(select private.tenant_id()) and e.status in ('enrolled','completed')) as enrolled,
        (select coalesce(sum(capacity),0)::int from public.sections where tenant_id=(select private.tenant_id())) as capacity,
        (select round(avg(final_percentage)::numeric,1)::float8 from public.enrollments where tenant_id=(select private.tenant_id()) and status='completed' and final_percentage is not null) as average_grade,
        (select case when count(*)>0 then round(100.0*count(*) filter(where status in ('present','late'))/count(*),1)::float8 end from public.attendance_records where tenant_id=(select private.tenant_id())) as attendance,
        (select count(distinct student_id)::int from public.student_attendance_summary where tenant_id=(select private.tenant_id()) and attendance_percentage < 85) as at_risk_students`;
    const departments = await tx.$queryRaw<Array<{ id: string; code: string; name: string; students: number; courses: number; faculty: string }>>`
      select d.id::text as id,d.code,d.name,
        count(distinct e.student_id)::int as students,count(distinct c.id)::int as courses,f.name as faculty
      from public.departments d join public.faculties f on f.id=d.faculty_id and f.tenant_id=d.tenant_id left join public.courses c on c.department_id=d.id and c.tenant_id=d.tenant_id
      left join public.course_offerings o on o.course_id=c.id and o.tenant_id=c.tenant_id
      left join public.enrollments e on e.offering_id=o.id and e.tenant_id=o.tenant_id and e.status in ('enrolled','completed')
      where d.tenant_id=(select private.tenant_id()) group by d.id,d.code,d.name,f.name order by d.name`;
    const courses = await tx.$queryRaw<Array<{ id: string; code: string; title: string; enrolled: number; capacity: number; grade: number | null }>>`
      select c.id::text as id,c.code,c.title,
        (select count(distinct e.student_id)::int from public.course_offerings o join public.enrollments e on e.offering_id=o.id and e.tenant_id=o.tenant_id
          where o.course_id=c.id and o.tenant_id=c.tenant_id and e.status in ('enrolled','completed')) as enrolled,
        (select coalesce(sum(s.capacity),0)::int from public.course_offerings o join public.sections s on s.offering_id=o.id and s.tenant_id=o.tenant_id
          where o.course_id=c.id and o.tenant_id=c.tenant_id ) as capacity,
        (select round(avg(e.final_percentage)::numeric,1)::float8 from public.course_offerings o join public.enrollments e on e.offering_id=o.id and e.tenant_id=o.tenant_id
          where o.course_id=c.id and o.tenant_id=c.tenant_id and e.status='completed' and e.final_percentage is not null) as grade
      from public.courses c where c.tenant_id=(select private.tenant_id()) and c.is_active
      order by c.code limit 200`;
    return { role: "Administrator", totals: totals[0], departments, courses };
  }));
};

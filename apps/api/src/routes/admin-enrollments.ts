import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const StatusBody = z.object({ status: z.enum(["dropped", "withdrawn"]) }).strict();
const CreateEnrollmentBody = z.object({
  studentId: z.string().uuid(), offeringId: z.string().uuid(),
  sectionIds: z.array(z.string().uuid()).min(1).max(10).refine((ids) => new Set(ids).size === ids.length, "Section choices must be unique."),
}).strict();

type EnrollmentRow = {
  id: string; student_id: string; student_name: string; institutional_id: string | null;
  course_code: string | null; course_title: string | null; term_name: string | null; status: string;
  credit_hours: number | null; enrolled_at: Date; waitlist_position: number | null;
  section_codes: string[];
};

async function requireEnrollmentManager(tx: import("../db.ts").Tx) {
  const rows = await tx.$queryRaw<{ allowed: boolean; global_allowed: boolean; can_manage_users: boolean }[]>`
    select exists (select 1 from public.course_offerings o
      where o.tenant_id=(select private.tenant_id())
        and private.has_permission_for_offering('enrollment.manage',o.id)) as allowed,
      private.has_permission('enrollment.manage') as global_allowed,
      private.has_permission('users.manage') as can_manage_users`;
  if (!rows[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage enrolments.");
  return { globalAllowed: rows[0].global_allowed, canManageUsers: rows[0].can_manage_users };
}

export const adminEnrollmentRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/enrollments", async (request) => request.withDb(async (tx) => {
    const permissions = await requireEnrollmentManager(tx);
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
    })), truncated: rows.length === 500,
      canCreate: permissions.globalAllowed && permissions.canManageUsers };
  }));

  api.get("/admin/enrollment-options", async (request) => request.withDb(async (tx) => {
    const permissions = await requireEnrollmentManager(tx);
    if (!permissions.globalAllowed || !permissions.canManageUsers) {
      throw new ApiError(403, "forbidden", "Creating enrolments requires university-wide enrolment and account-directory permissions.");
    }
    const students = await tx.$queryRaw<Array<{ id: string; name: string; institutional_id: string | null }>>`
      select u.id::text as id,coalesce(nullif(p.display_name,''),u.institutional_id,'Student') as name,u.institutional_id
      from public.users u left join public.user_profiles p on p.user_id=u.id and p.tenant_id=u.tenant_id
      where u.tenant_id=(select private.tenant_id()) and u.user_type='non_staff' and u.status='active'
      order by coalesce(nullif(p.display_name,''),u.institutional_id,'Student') limit 1000`;
    const offerings = await tx.$queryRaw<Array<{ id: string; course_code: string; course_title: string; credit_hours: number;
      term_id: string; term_name: string; department_id: string | null }>>`
      select o.id::text as id,c.code as course_code,c.title as course_title,c.credit_hours::float8 as credit_hours,
        t.id::text as term_id,t.name as term_name,c.department_id::text as department_id
      from public.course_offerings o
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
      where o.tenant_id=(select private.tenant_id()) and o.status='published' and c.is_active
        and t.status='registration'
        and (t.registration_opens_at is null or t.registration_opens_at<=now())
        and (t.registration_closes_at is null or t.registration_closes_at>=now())
        and private.has_permission_for_offering('enrollment.manage',o.id)
        and exists (select 1 from public.sections s where s.offering_id=o.id and s.tenant_id=o.tenant_id
          and exists (select 1 from public.section_meetings m where m.section_id=s.id and m.tenant_id=s.tenant_id))
      order by t.starts_on desc nulls last,c.code limit 500`;
    const offeringIds = offerings.map((offering) => offering.id);
    let sections: Array<{ id: string; offering_id: string; code: string; kind: string; capacity: number | null;
      enrolled_count: number; meetings: Array<{ id: string; dayOfWeek: number; startsAt: string; endsAt: string; meetingType: string; roomId: string | null }> }> = [];
    if (offeringIds.length) {
      sections = await tx.$queryRaw<typeof sections>`
        select s.id::text as id,s.offering_id::text as offering_id,s.code,s.kind::text as kind,s.capacity,
          count(distinct e.id) filter (where e.status='enrolled')::int as enrolled_count,
          coalesce(jsonb_agg(jsonb_build_object('id',m.id::text,'dayOfWeek',m.day_of_week,
            'startsAt',m.starts_at::text,'endsAt',m.ends_at::text,'meetingType',m.meeting_type,'roomId',m.room_id::text)
            order by m.day_of_week,m.starts_at) filter (where m.id is not null),'[]'::jsonb) as meetings
        from public.sections s
        left join public.section_meetings m on m.section_id=s.id and m.tenant_id=s.tenant_id
        left join public.student_meetings sm on sm.meeting_id=m.id and sm.tenant_id=m.tenant_id
        left join public.enrollments e on e.id=sm.enrollment_id and e.tenant_id=sm.tenant_id
        where s.tenant_id=(select private.tenant_id()) and s.offering_id=any(${offeringIds}::uuid[])
          and exists (select 1 from public.section_meetings scheduled where scheduled.section_id=s.id and scheduled.tenant_id=s.tenant_id)
        group by s.id,s.offering_id,s.code,s.kind,s.capacity order by s.offering_id,s.kind,s.code`;
    }
    return {
      students: students.map((student) => ({ id: student.id, name: student.name, institutionalId: student.institutional_id })),
      offerings: offerings.map((offering) => ({
        id: offering.id, courseCode: offering.course_code, courseTitle: offering.course_title,
        creditHours: offering.credit_hours, termId: offering.term_id, term: offering.term_name,
        departmentId: offering.department_id,
        sections: sections.filter((section) => section.offering_id === offering.id).map((section) => ({
          id: section.id, code: section.code, kind: section.kind, capacity: section.capacity,
          enrolled: section.enrolled_count, available: section.capacity === null ? null : Math.max(0, section.capacity - section.enrolled_count),
          meetings: section.meetings,
        })),
      })),
    };
  }));

  api.post("/admin/enrollments", { schema: { body: CreateEnrollmentBody } }, async (request) => request.withDb(async (tx) => {
    const permissions = await requireEnrollmentManager(tx);
    if (!permissions.globalAllowed || !permissions.canManageUsers) {
      throw new ApiError(403, "forbidden", "Creating enrolments requires university-wide enrolment and account-directory permissions.");
    }
    const student = await tx.$queryRaw<{ id: string }[]>`
      select id::text as id from public.users where id=${request.body.studentId}::uuid
        and tenant_id=(select private.tenant_id()) and user_type='non_staff' and status='active'
      for update`;
    if (!student[0]) throw new ApiError(404, "not_found", "Active student account not found in this university.");

    const offerings = await tx.$queryRaw<Array<{ id: string; course_id: string; term_id: string; department_id: string | null;
      credit_hours: number; term_status: string; registration_opens_at: Date | null; registration_closes_at: Date | null;
      max_credits_per_term: number }>>`
      select o.id::text as id,o.course_id::text as course_id,o.term_id::text as term_id,c.department_id::text as department_id,
        c.credit_hours::float8 as credit_hours,t.status::text as term_status,t.registration_opens_at,t.registration_closes_at,
        tn.max_credits_per_term::float8 as max_credits_per_term
      from public.course_offerings o
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
      join public.tenants tn on tn.id=o.tenant_id
      where o.id=${request.body.offeringId}::uuid and o.tenant_id=(select private.tenant_id())
        and o.status='published' and c.is_active and private.has_permission_for_offering('enrollment.manage',o.id)
      for share of o,c,t`;
    const offering = offerings[0];
    if (!offering) throw new ApiError(404, "not_found", "Published course offering not found in your university scope.");
    const now = new Date();
    if (offering.term_status !== 'registration'
      || (offering.registration_opens_at && offering.registration_opens_at > now)
      || (offering.registration_closes_at && offering.registration_closes_at < now)) {
      throw new ApiError(409, "conflict", "The registration window for this term is not open.");
    }

    if (offering.department_id) {
      const program = await tx.$queryRaw<{ id: string }[]>`
        select sp.program_id::text as id from public.student_programs sp
        join public.programs p on p.id=sp.program_id and p.tenant_id=sp.tenant_id
        where sp.student_id=${request.body.studentId}::uuid and sp.tenant_id=(select private.tenant_id())
          and sp.status='active' and p.department_id=${offering.department_id}::uuid limit 1`;
      if (!program[0]) throw new ApiError(409, "conflict", "The student has no active programme in the course's department.");
    }

    const duplicate = await tx.$queryRaw<{ id: string }[]>`
      select id::text as id from public.enrollments where tenant_id=(select private.tenant_id())
        and student_id=${request.body.studentId}::uuid and offering_id=${request.body.offeringId}::uuid
        and status in ('enrolled','waitlisted') limit 1`;
    if (duplicate[0]) throw new ApiError(409, "conflict", "The student is already enrolled or waitlisted in this offering.");

    // A student's section is recorded through its meeting times, so only scheduled sections count.
    const allKinds = await tx.$queryRaw<{ kind: string }[]>`
      select distinct s.kind::text as kind from public.sections s where s.offering_id=${request.body.offeringId}::uuid
        and s.tenant_id=(select private.tenant_id())
        and exists (select 1 from public.section_meetings m where m.section_id=s.id and m.tenant_id=s.tenant_id)
      order by kind`;
    const lockedSections = await tx.$queryRaw<Array<{ id: string; code: string; kind: string; capacity: number | null }>>`
      select s.id::text as id,s.code,s.kind::text as kind,s.capacity from public.sections s
      where s.id=any(${request.body.sectionIds}::uuid[]) and s.offering_id=${request.body.offeringId}::uuid
        and s.tenant_id=(select private.tenant_id())
        and exists (select 1 from public.section_meetings m where m.section_id=s.id and m.tenant_id=s.tenant_id)
      order by s.id for update of s`;
    const selectedKinds = lockedSections.map((section) => section.kind).sort();
    const expectedKinds = allKinds.map((section) => section.kind).sort();
    if (lockedSections.length !== request.body.sectionIds.length || selectedKinds.length !== expectedKinds.length
      || selectedKinds.some((kind, index) => kind !== expectedKinds[index])) {
      throw new ApiError(400, "invalid_request", "Select exactly one valid section for every section type in this offering.");
    }

    const prerequisites = await tx.$queryRaw<Array<{ prerequisite_course_id: string; kind: string; minimum_grade_points: number | null; code: string }>>`
      select cp.prerequisite_course_id::text as prerequisite_course_id,cp.kind::text as kind,
        cp.minimum_grade_points::float8 as minimum_grade_points,c.code
      from public.course_prerequisites cp join public.courses c on c.id=cp.prerequisite_course_id and c.tenant_id=cp.tenant_id
      where cp.course_id=${offering.course_id}::uuid and cp.tenant_id=(select private.tenant_id())`;
    for (const prerequisite of prerequisites) {
      const satisfied = await tx.$queryRaw<{ satisfied: boolean }[]>`
        select exists (
          select 1 from public.enrollments e
          left join public.course_offerings prior on prior.id=e.offering_id and prior.tenant_id=e.tenant_id
          where e.tenant_id=(select private.tenant_id()) and e.student_id=${request.body.studentId}::uuid
            and coalesce(e.course_id,prior.course_id)=${prerequisite.prerequisite_course_id}::uuid
            and ((e.status='completed' and (${prerequisite.minimum_grade_points ?? null}::numeric is null
              or e.final_grade_points>=${prerequisite.minimum_grade_points ?? null}::numeric))
              or (${prerequisite.kind === 'corequisite'} and e.status='enrolled' and prior.term_id=${offering.term_id}::uuid))
        ) as satisfied`;
      if (!satisfied[0]?.satisfied) {
        throw new ApiError(409, "conflict", `Prerequisite ${prerequisite.code} has not been satisfied.`);
      }
    }

    const credits = await tx.$queryRaw<{ total: number }[]>`
      select coalesce(sum(coalesce(c.credit_hours,e.credit_hours_attempted)),0)::float8 as total
      from public.enrollments e
      left join public.course_offerings o on o.id=e.offering_id and o.tenant_id=e.tenant_id
      left join public.courses c on c.id=coalesce(o.course_id,e.course_id) and c.tenant_id=e.tenant_id
      where e.tenant_id=(select private.tenant_id()) and e.student_id=${request.body.studentId}::uuid
        and coalesce(o.term_id,e.term_id)=${offering.term_id}::uuid and e.status='enrolled'`;
    if ((credits[0]?.total ?? 0) + offering.credit_hours > offering.max_credits_per_term) {
      throw new ApiError(409, "conflict", `This enrolment would exceed the university credit limit of ${offering.max_credits_per_term} for the term.`);
    }

    const capacity = await tx.$queryRaw<Array<{ id: string; enrolled_count: number }>>`
      select s.id::text as id,count(distinct e.id) filter (where e.status='enrolled')::int as enrolled_count
      from public.sections s
      left join public.section_meetings m on m.section_id=s.id and m.tenant_id=s.tenant_id
      left join public.student_meetings sm on sm.meeting_id=m.id and sm.tenant_id=m.tenant_id
      left join public.enrollments e on e.id=sm.enrollment_id and e.tenant_id=sm.tenant_id
      where s.id=any(${request.body.sectionIds}::uuid[]) and s.tenant_id=(select private.tenant_id())
      group by s.id`;
    const full = lockedSections.find((section) => section.capacity !== null
      && (capacity.find((row) => row.id === section.id)?.enrolled_count ?? 0) >= section.capacity);
    if (full) throw new ApiError(409, "conflict", `Section ${full.code} is full. Choose another section; waitlist promotion is handled separately.`);

    const meetingIds = await tx.$queryRaw<{ id: string }[]>`
      select id::text as id from public.section_meetings where tenant_id=(select private.tenant_id())
        and section_id=any(${request.body.sectionIds}::uuid[])`;
    if (meetingIds.length) {
      const clashes = await tx.$queryRaw<{ conflict: boolean }[]>`
        select exists (
          select 1 from public.student_meetings existing_assignment
          join public.enrollments e on e.id=existing_assignment.enrollment_id and e.tenant_id=existing_assignment.tenant_id
          join public.course_offerings prior_offering on prior_offering.id=e.offering_id and prior_offering.tenant_id=e.tenant_id
          join public.section_meetings prior_meeting on prior_meeting.id=existing_assignment.meeting_id and prior_meeting.tenant_id=existing_assignment.tenant_id
          join public.section_meetings selected_meeting on selected_meeting.id=any(${meetingIds.map((meeting) => meeting.id)}::uuid[])
          where e.tenant_id=(select private.tenant_id()) and e.student_id=${request.body.studentId}::uuid
            and e.status='enrolled' and prior_offering.term_id=${offering.term_id}::uuid
            and prior_meeting.day_of_week=selected_meeting.day_of_week
            and prior_meeting.starts_at<selected_meeting.ends_at and selected_meeting.starts_at<prior_meeting.ends_at
        ) as conflict`;
      if (clashes[0]?.conflict) throw new ApiError(409, "conflict", "The selected class times conflict with the student's existing timetable.");
    }

    const inserted = await tx.$queryRaw<{ id: string }[]>`
      insert into public.enrollments(tenant_id,student_id,offering_id,status)
      values ((select private.tenant_id()),${request.body.studentId}::uuid,${request.body.offeringId}::uuid,'enrolled')
      returning id::text as id`;
    if (!inserted[0]) throw new ApiError(409, "conflict", "The enrolment could not be created.");
    if (meetingIds.length) {
      await tx.$executeRaw`
        insert into public.student_meetings(tenant_id,enrollment_id,meeting_id)
        select (select private.tenant_id()),${inserted[0].id}::uuid,m.id
        from public.section_meetings m where m.id=any(${meetingIds.map((meeting) => meeting.id)}::uuid[])
          and m.tenant_id=(select private.tenant_id())`;
    }
    return { id: inserted[0].id, status: 'enrolled', sections: lockedSections.map((section) => section.code) };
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

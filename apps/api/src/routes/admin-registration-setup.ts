import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Tx } from "../db.ts";
import { ApiError } from "../errors.ts";

// Registration setup: what has to be true before students can be enrolled in a term.
// - Academic managers (academic.manage) set a term's status and registration window, publish
//   offerings and set section capacities. Row-level security enforces the permission.
// - A course's teacher submits its grading setup; university leadership approves it or asks for
//   changes. The database functions enforce both, and an offering under a grading policy cannot be
//   published until its setup is approved.

const IdParams = z.object({ id: z.string().uuid() }).strict();
const Timestamp = z.string().datetime({ offset: true }).nullable();

const TermBody = z.object({
  status: z.enum(["planned", "registration", "in_progress", "completed"]).optional(),
  registrationOpensAt: Timestamp.optional(),
  registrationClosesAt: Timestamp.optional(),
  addDropEndsAt: Timestamp.optional(),
}).strict().refine((body) => Object.keys(body).length > 0, "Change at least one setting.");

const OfferingStatusBody = z.object({ status: z.enum(["published", "draft"]) }).strict();

const SectionBody = z.object({
  capacity: z.number().int().min(0).max(10000).nullable().optional(),
  waitlistCapacity: z.number().int().min(0).max(10000).optional(),
}).strict().refine((body) => Object.keys(body).length > 0, "Change at least one setting.");

const ReviewBody = z.object({
  approved: z.boolean(),
  notes: z.string().trim().max(2000).optional(),
}).strict().refine((body) => body.approved || (body.notes ?? "").length >= 3, {
  message: "Say what needs to change when asking for changes.", path: ["notes"],
});

const CourseQuery = z.object({ code: z.string().trim().min(1).max(32) }).strict();

type Permissions = { can_manage: boolean; can_manage_sections: boolean; can_approve: boolean };

async function permissions(tx: Tx): Promise<Permissions> {
  const rows = await tx.$queryRaw<Permissions[]>`
    select private.has_permission('academic.manage') as can_manage,
      private.has_permission('academic.manage') and private.has_permission('users.manage') as can_manage_sections,
      private.can_manage_grading_policies() as can_approve`;
  return rows[0] ?? { can_manage: false, can_manage_sections: false, can_approve: false };
}

async function requireManager(tx: Tx) {
  if (!(await permissions(tx)).can_manage) {
    throw new ApiError(403, "forbidden", "Registration setup requires academic management permission.");
  }
}

type ReviewRow = {
  offering_id: string; version: number; status: string; submitted_at: Date; submitted_by_name: string | null;
  reviewed_at: Date | null; review_notes: string | null; components_snapshot: unknown;
};

/** The latest grading review of each offering the caller may read (teachers and leadership). */
async function latestReviews(tx: Tx, offeringIds: string[]): Promise<Map<string, ReviewRow>> {
  if (!offeringIds.length) return new Map();
  const rows = await tx.$queryRaw<ReviewRow[]>`
    select distinct on (r.offering_id) r.offering_id::text as offering_id, r.version, r.status, r.submitted_at,
      submitter.display_name as submitted_by_name, r.reviewed_at, r.review_notes, r.components_snapshot
    from public.course_grading_config_reviews r
    left join lateral (select display_name from public.directory_names(array[r.submitted_by]) limit 1) submitter on true
    where r.tenant_id=(select private.tenant_id()) and r.offering_id=any(${offeringIds}::uuid[])
    order by r.offering_id, r.version desc`;
  return new Map(rows.map((row) => [row.offering_id, row]));
}

const reviewJson = (row: ReviewRow | undefined) => row ? {
  version: row.version, status: row.status, submittedAt: row.submitted_at.toISOString(),
  submittedBy: row.submitted_by_name, reviewedAt: row.reviewed_at?.toISOString() ?? null,
  notes: row.review_notes, components: componentsOf(row.components_snapshot),
} : null;

function componentsOf(snapshot: unknown) {
  const list = (snapshot as { components?: unknown } | null)?.components;
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    const c = item as { name?: unknown; category?: unknown; weight?: unknown };
    return { name: String(c.name ?? ""), category: String(c.category ?? ""), weight: Number(c.weight ?? 0) };
  });
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
const isoDate = (value: Date | null) => value ? value.toISOString().slice(0, 10) : null;

export const adminRegistrationSetupRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/registration-setup", async (request) => request.withDb(async (tx) => {
    const access = await permissions(tx);
    if (!access.can_manage && !access.can_approve) {
      throw new ApiError(403, "forbidden", "Registration setup requires academic management or grading approval permission.");
    }

    const terms = await tx.$queryRaw<Array<{
      id: string; code: string; name: string; status: string; starts_on: Date | null; ends_on: Date | null;
      registration_opens_at: Date | null; registration_closes_at: Date | null; add_drop_ends_at: Date | null;
    }>>`
      select t.id::text as id,t.code,t.name,t.status::text as status,t.starts_on,t.ends_on,
        t.registration_opens_at,t.registration_closes_at,t.add_drop_ends_at
      from public.terms t
      where t.tenant_id=(select private.tenant_id())
        and (t.status<>'completed' or exists (select 1 from public.course_offerings o
          where o.term_id=t.id and o.tenant_id=t.tenant_id and o.status<>'archived'))
      order by t.starts_on nulls last,t.code`;

    const offerings = await tx.$queryRaw<Array<{
      id: string; term_id: string; course_code: string; course_title: string; status: string;
      grading_config_status: string; approval_required: boolean; active_enrollments: number;
    }>>`
      select o.id::text as id,o.term_id::text as term_id,c.code as course_code,c.title as course_title,
        o.status::text as status,o.grading_config_status,
        -- Publishing needs approved grading once the offering has, or would adopt, a grading policy.
        (o.grading_policy_id is not null or exists (select 1 from public.grading_policies gp
          where gp.tenant_id=o.tenant_id and gp.status='active' and gp.effective_from<=current_date
            and (gp.effective_until is null or gp.effective_until>=current_date))) as approval_required,
        (select count(*)::int from public.enrollments e where e.offering_id=o.id and e.tenant_id=o.tenant_id
          and e.status in ('enrolled','waitlisted')) as active_enrollments
      from public.course_offerings o
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      where o.tenant_id=(select private.tenant_id()) and o.status<>'archived'
      order by c.code`;

    const offeringIds = offerings.map((offering) => offering.id);
    const sections = offeringIds.length ? await tx.$queryRaw<Array<{
      id: string; offering_id: string; code: string; kind: string; group_code: string | null; capacity: number | null;
      waitlist_capacity: number; enrolled: number;
      meetings: Array<{ id: string; dayOfWeek: number; startsAt: string; endsAt: string; meetingType: string; roomId: string | null; room: string | null }>;
      instructors: Array<{ userId: string; name: string; role: string; status: string | null }>;
    }>>`
      select s.id::text as id,s.offering_id::text as offering_id,s.code,s.kind::text as kind,s.group_code,s.capacity,
        s.waitlist_capacity,
        (select count(distinct e.id)::int from public.section_meetings m
          join public.student_meetings sm on sm.meeting_id=m.id and sm.tenant_id=m.tenant_id
          join public.enrollments e on e.id=sm.enrollment_id and e.tenant_id=sm.tenant_id
          where m.section_id=s.id and m.tenant_id=s.tenant_id and e.status='enrolled') as enrolled,
        coalesce((select jsonb_agg(jsonb_build_object('id',m.id::text,'dayOfWeek',m.day_of_week,
            'startsAt',to_char(m.starts_at,'HH24:MI'),'endsAt',to_char(m.ends_at,'HH24:MI'),
            'meetingType',m.meeting_type,'roomId',m.room_id::text,'room',nullif(concat_ws(' ',b.code,r.code),''))
            order by m.day_of_week,m.starts_at)
          from public.section_meetings m
          left join public.rooms r on r.id=m.room_id and r.tenant_id=m.tenant_id
          left join public.buildings b on b.id=r.building_id and b.tenant_id=r.tenant_id
          where m.section_id=s.id and m.tenant_id=s.tenant_id),'[]'::jsonb) as meetings,
        -- Invited staff have no directory entry yet, so their own profile is the fallback.
        coalesce((select jsonb_agg(jsonb_build_object('userId',si.user_id::text,'role',si.role::text,
            'name',coalesce(d.display_name,nullif(p.display_name,''),'Invited instructor'),'status',u.status::text)
            order by si.role,coalesce(d.display_name,p.display_name))
          from public.section_instructors si
          left join public.users u on u.id=si.user_id and u.tenant_id=si.tenant_id
          left join public.user_profiles p on p.user_id=si.user_id and p.tenant_id=si.tenant_id
          left join lateral (select display_name from public.directory_names(array[si.user_id]) limit 1) d on true
          where si.section_id=s.id and si.tenant_id=s.tenant_id),'[]'::jsonb) as instructors
      from public.sections s
      where s.tenant_id=(select private.tenant_id()) and s.offering_id=any(${offeringIds}::uuid[])
      order by s.kind,s.code` : [];
    const reviews = await latestReviews(tx, offeringIds);

    return {
      permissions: { canManage: access.can_manage, canManageSections: access.can_manage_sections, canApproveGrading: access.can_approve },
      terms: terms.map((term) => ({
        id: term.id, code: term.code, name: term.name, status: term.status,
        startsOn: isoDate(term.starts_on), endsOn: isoDate(term.ends_on),
        registrationOpensAt: iso(term.registration_opens_at), registrationClosesAt: iso(term.registration_closes_at),
        addDropEndsAt: iso(term.add_drop_ends_at),
      })),
      offerings: offerings.map((offering) => {
        const own = sections.filter((section) => section.offering_id === offering.id);
        return {
          id: offering.id, termId: offering.term_id, courseCode: offering.course_code, courseTitle: offering.course_title,
          status: offering.status, gradingStatus: offering.grading_config_status,
          gradingApprovalRequired: offering.approval_required,
          activeEnrollments: offering.active_enrollments,
          instructors: [...new Set(own.flatMap((section) => section.instructors.map((person) => person.name)))].sort(),
          latestReview: reviewJson(reviews.get(offering.id)),
          sections: own.map((section) => ({
            id: section.id, code: section.code, kind: section.kind, groupCode: section.group_code, capacity: section.capacity,
            waitlistCapacity: section.waitlist_capacity, enrolled: section.enrolled,
            meetings: section.meetings, instructors: section.instructors,
          })),
        };
      }),
    };
  }));

  api.patch("/admin/terms/:id", { schema: { params: IdParams, body: TermBody } }, async (request) => request.withDb(async (tx) => {
    await requireManager(tx);
    const current = await tx.$queryRaw<Array<{ registration_opens_at: Date | null; registration_closes_at: Date | null; add_drop_ends_at: Date | null }>>`
      select registration_opens_at,registration_closes_at,add_drop_ends_at from public.terms
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id()) for update`;
    if (!current[0]) throw new ApiError(404, "not_found", "Term not found in your university.");

    const body = request.body;
    const pick = (key: "registrationOpensAt" | "registrationClosesAt" | "addDropEndsAt", existing: Date | null) =>
      body[key] === undefined ? existing : body[key] === null ? null : new Date(body[key] as string);
    const opens = pick("registrationOpensAt", current[0].registration_opens_at);
    const closes = pick("registrationClosesAt", current[0].registration_closes_at);
    const addDrop = pick("addDropEndsAt", current[0].add_drop_ends_at);
    if (opens && closes && closes <= opens) {
      throw new ApiError(400, "invalid_request", "Registration must close after it opens.");
    }
    if (opens && addDrop && addDrop < opens) {
      throw new ApiError(400, "invalid_request", "The add/drop deadline cannot be before registration opens.");
    }

    const rows = await tx.$queryRaw<{ id: string }[]>`
      update public.terms set
        status=coalesce(${body.status ?? null}::public.term_status,status),
        registration_opens_at=${opens}::timestamptz,
        registration_closes_at=${closes}::timestamptz,
        add_drop_ends_at=${addDrop}::timestamptz
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to change this term.");
    return { id: rows[0].id };
  }));

  api.patch("/admin/offerings/:id/status", { schema: { params: IdParams, body: OfferingStatusBody } }, async (request) => request.withDb(async (tx) => {
    await requireManager(tx);
    const found = await tx.$queryRaw<Array<{ status: string; sections: number; active_enrollments: number }>>`
      select o.status::text as status,
        -- A section is offered for enrolment only once it has a meeting time.
        (select count(*)::int from public.sections s where s.offering_id=o.id and s.tenant_id=o.tenant_id
          and exists (select 1 from public.section_meetings m where m.section_id=s.id and m.tenant_id=s.tenant_id)) as sections,
        (select count(*)::int from public.enrollments e where e.offering_id=o.id and e.tenant_id=o.tenant_id
          and e.status in ('enrolled','waitlisted')) as active_enrollments
      from public.course_offerings o
      where o.id=${request.params.id}::uuid and o.tenant_id=(select private.tenant_id()) for update`;
    const offering = found[0];
    if (!offering) throw new ApiError(404, "not_found", "Course offering not found in your university.");
    if (offering.status === "archived") throw new ApiError(409, "conflict", "An archived offering cannot be changed here.");
    if (request.body.status === "published" && offering.sections === 0) {
      throw new ApiError(409, "conflict", "Add a section with at least one meeting time before publishing, so students can be enrolled.");
    }
    if (request.body.status === "draft" && offering.active_enrollments > 0) {
      throw new ApiError(409, "conflict", "Students are enrolled or waitlisted in this offering. Withdraw them before unpublishing it.");
    }
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      update public.course_offerings set status=${request.body.status}::public.offering_status
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())
      returning id::text as id,status::text as status`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to change this offering.");
    return rows[0];
  }));

  api.patch("/admin/sections/:id", { schema: { params: IdParams, body: SectionBody } }, async (request) => request.withDb(async (tx) => {
    await requireManager(tx);
    const found = await tx.$queryRaw<Array<{ capacity: number | null; waitlist_capacity: number; enrolled: number }>>`
      select s.capacity,s.waitlist_capacity,
        (select count(distinct e.id)::int from public.section_meetings m
          join public.student_meetings sm on sm.meeting_id=m.id and sm.tenant_id=m.tenant_id
          join public.enrollments e on e.id=sm.enrollment_id and e.tenant_id=sm.tenant_id
          where m.section_id=s.id and m.tenant_id=s.tenant_id and e.status='enrolled') as enrolled
      from public.sections s
      where s.id=${request.params.id}::uuid and s.tenant_id=(select private.tenant_id()) for update`;
    const section = found[0];
    if (!section) throw new ApiError(404, "not_found", "Section not found in your university.");
    const capacity = request.body.capacity === undefined ? section.capacity : request.body.capacity;
    const waitlist = request.body.waitlistCapacity ?? section.waitlist_capacity;
    if (capacity !== null && capacity < section.enrolled) {
      throw new ApiError(409, "conflict", `This section already has ${section.enrolled} enrolled students, so its capacity cannot be lower.`);
    }
    const rows = await tx.$queryRaw<{ id: string; capacity: number | null; waitlist_capacity: number }[]>`
      update public.sections set capacity=${capacity}::int,waitlist_capacity=${waitlist}::int
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())
      returning id::text as id,capacity,waitlist_capacity`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to change this section.");
    return { id: rows[0].id, capacity: rows[0].capacity, waitlistCapacity: rows[0].waitlist_capacity };
  }));

  api.post("/admin/offerings/:id/grading-review", { schema: { params: IdParams, body: ReviewBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      select public.review_course_grading_config(${request.params.id}::uuid, ${request.body.approved},
        ${request.body.notes ?? null})::text as id`;
    return { reviewId: rows[0]!.id, status: request.body.approved ? "approved" : "changes_requested" };
  }));

  // The grading setup of each offering of a course that the caller teaches.
  api.get("/teaching/grading-setup", { schema: { querystring: CourseQuery } }, async (request) => request.withDb(async (tx) => {
    const offerings = await tx.$queryRaw<Array<{
      id: string; term_name: string; status: string; grading_config_status: string;
      policy_name: string | null; remainder_weight: number | null; components: unknown;
    }>>`
      select o.id::text as id,t.name as term_name,o.status::text as status,o.grading_config_status,
        gp.name as policy_name,gp.configurable_remainder_weight::float8 as remainder_weight,
        coalesce((select jsonb_agg(jsonb_build_object('name',gc.name,'category',gc.category,'weight',gc.weight)
          order by gc.category,gc.name) from public.grade_components gc
          where gc.offering_id=o.id and gc.tenant_id=o.tenant_id),'[]'::jsonb) as components
      from public.course_offerings o
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
      left join public.grading_policies gp on gp.id=o.grading_policy_id and gp.tenant_id=o.tenant_id
      where c.code=${request.query.code} and o.tenant_id=(select private.tenant_id())
        and o.status<>'archived' and private.teaches_offering(o.id)
      order by t.starts_on desc nulls last`;
    const reviews = await latestReviews(tx, offerings.map((offering) => offering.id));
    return {
      offerings: offerings.map((offering) => ({
        id: offering.id, term: offering.term_name, status: offering.status, gradingStatus: offering.grading_config_status,
        policy: offering.policy_name ? { name: offering.policy_name, configurableRemainderWeight: offering.remainder_weight } : null,
        components: componentsOf({ components: offering.components }),
        latestReview: reviewJson(reviews.get(offering.id)),
      })),
    };
  }));

  api.post("/teaching/offerings/:id/grading-setup/submit", { schema: { params: IdParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      select public.submit_course_grading_config(${request.params.id}::uuid)::text as id`;
    return { reviewId: rows[0]!.id, status: "submitted" };
  }));
};

import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Tx } from "../db.ts";
import { ApiError } from "../errors.ts";

// Section setup: the registrar creates an offering's sections, gives them weekly meeting times and
// assigns their instructors. A student's section is recorded through its meeting times, so a
// section is offered for enrolment only once it has at least one. Row-level security limits every
// write to academic managers; the checks here keep timetables free of clashes and refuse changes
// that would rewrite enrolled students' timetables or delete records that depend on a section.

const IdParams = z.object({ id: z.string().uuid() }).strict();
const InstructorParams = z.object({ id: z.string().uuid(), userId: z.string().uuid() }).strict();
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const SectionBody = z.object({
  code: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9 +_.-]*$/),
  kind: z.enum(["lecture", "lab", "tutorial"]),
  groupCode: z.string().trim().max(32).nullable().optional(),
  capacity: z.number().int().min(0).max(10000).nullable().optional(),
  waitlistCapacity: z.number().int().min(0).max(10000).optional(),
}).strict();

const MeetingBody = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startsAt: Time,
  endsAt: Time,
  meetingType: z.enum(["lecture", "lab", "tutorial", "tutorial_lab", "graduation_project"]),
  roomId: z.string().uuid().nullable().optional(),
}).strict();

const InstructorBody = z.object({
  userId: z.string().uuid(),
  role: z.enum(["instructor", "teaching_assistant"]).optional(),
}).strict();

/** Role keys whose holders teach; they are listed first when choosing an instructor. */
const TEACHING_ROLES = ["instructor", "teaching_assistant", "assistant_lecturer", "lecturer",
  "assistant_professor", "associate_professor", "professor", "course_leader"];

const DEPENDENT_LABELS: Record<string, string> = {
  students: "enrolled students", attendance: "attendance sessions", assessments: "assessments",
  announcements: "announcements", teaching_drafts: "teaching drafts",
};

/** Sections are academic records; choosing instructors also reads staff accounts, which needs users.manage. */
async function requireSectionManager(tx: Tx) {
  const rows = await tx.$queryRaw<{ allowed: boolean }[]>`
    select private.has_permission('academic.manage') and private.has_permission('users.manage') as allowed`;
  if (!rows[0]?.allowed) {
    throw new ApiError(403, "forbidden", "Section setup requires academic management and staff directory permission.");
  }
}

/** Refuses a change that would leave a published offering with no section students can be placed in. */
async function keepPublishedOfferingScheduled(tx: Tx, section: LockedSection, removing: { sectionId?: string; meetingId?: string }) {
  if (section.offering_status !== "published") return;
  const rows = await tx.$queryRaw<{ remaining: number }[]>`
    select count(distinct s.id)::int as remaining from public.sections s
    join public.section_meetings m on m.section_id=s.id and m.tenant_id=s.tenant_id
    where s.offering_id=${section.offering_id}::uuid and s.tenant_id=(select private.tenant_id())
      and (${removing.sectionId ?? null}::uuid is null or s.id<>${removing.sectionId ?? null}::uuid)
      and (${removing.meetingId ?? null}::uuid is null or m.id<>${removing.meetingId ?? null}::uuid)`;
  if (!rows[0]?.remaining) {
    throw new ApiError(409, "conflict", "This is the published offering's last scheduled section. Unpublish the offering first, or add another meeting time.");
  }
}

type LockedSection = { id: string; offering_id: string; term_id: string; code: string; offering_status: string; dependents: string[] };

/** The section, locked, with its offering's term and what already depends on it. */
async function lockSection(tx: Tx, id: string): Promise<LockedSection> {
  const rows = await tx.$queryRaw<LockedSection[]>`
    select s.id::text as id,s.offering_id::text as offering_id,o.term_id::text as term_id,s.code,
      o.status::text as offering_status,coalesce(private.section_dependents(s.id),'{}'::text[]) as dependents
    from public.sections s
    join public.course_offerings o on o.id=s.offering_id and o.tenant_id=s.tenant_id
    where s.id=${id}::uuid and s.tenant_id=(select private.tenant_id())
    for update of s`;
  if (!rows[0]) throw new ApiError(404, "not_found", "Section not found in your university.");
  return rows[0];
}

const describe = (dependents: string[]) => dependents.map((key) => DEPENDENT_LABELS[key] ?? key).join(", ");

/** A clash of one meeting time with another in the same term, described for the registrar. */
type Clash = { course_code: string; section_code: string; who: string | null };

async function roomClash(tx: Tx, termId: string, roomId: string, day: number, startsAt: string, endsAt: string) {
  const rows = await tx.$queryRaw<Clash[]>`
    select c.code as course_code,s.code as section_code,null::text as who
    from public.section_meetings m
    join public.sections s on s.id=m.section_id and s.tenant_id=m.tenant_id
    join public.course_offerings o on o.id=m.offering_id and o.tenant_id=m.tenant_id
    join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
    where m.tenant_id=(select private.tenant_id()) and m.room_id=${roomId}::uuid
      and o.term_id=${termId}::uuid and o.status<>'archived' and m.day_of_week=${day}
      and m.starts_at<${endsAt}::time and ${startsAt}::time<m.ends_at
    limit 1`;
  return rows[0] ?? null;
}

/** Whether any of the people teaching `sectionId` (or only `userId`) already teach at that time. */
async function instructorClash(tx: Tx, termId: string, sectionId: string, slots: Array<{ day: number; startsAt: string; endsAt: string }>, userId?: string) {
  for (const slot of slots) {
    const rows = await tx.$queryRaw<Clash[]>`
      select c.code as course_code,other_section.code as section_code,
        coalesce(d.display_name,nullif(p.display_name,''),'An assigned instructor') as who
      from public.section_instructors mine
      join public.section_instructors theirs on theirs.user_id=mine.user_id and theirs.tenant_id=mine.tenant_id
        and theirs.section_id<>mine.section_id
      join public.section_meetings m on m.section_id=theirs.section_id and m.tenant_id=theirs.tenant_id
      join public.sections other_section on other_section.id=m.section_id and other_section.tenant_id=m.tenant_id
      join public.course_offerings o on o.id=m.offering_id and o.tenant_id=m.tenant_id
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      left join public.user_profiles p on p.user_id=mine.user_id and p.tenant_id=mine.tenant_id
      left join lateral (select display_name from public.directory_names(array[mine.user_id]) limit 1) d on true
      where mine.tenant_id=(select private.tenant_id()) and mine.section_id=${sectionId}::uuid
        and (${userId ?? null}::uuid is null or mine.user_id=${userId ?? null}::uuid)
        and o.term_id=${termId}::uuid and o.status<>'archived' and m.day_of_week=${slot.day}
        and m.starts_at<${slot.endsAt}::time and ${slot.startsAt}::time<m.ends_at
      limit 1`;
    if (rows[0]) return rows[0];
  }
  return null;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const adminSectionSetupRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  // Rooms and staff to choose from when setting up sections.
  api.get("/admin/section-setup/options", async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const rooms = await tx.$queryRaw<Array<{ id: string; code: string; name: string | null; building: string; capacity: number | null; room_type: string }>>`
      select r.id::text as id,r.code,r.name,b.code as building,r.capacity,r.room_type::text as room_type
      from public.rooms r join public.buildings b on b.id=r.building_id and b.tenant_id=r.tenant_id
      where r.tenant_id=(select private.tenant_id())
      order by b.code,r.code`;
    const staff = await tx.$queryRaw<Array<{ id: string; name: string; status: string; teaching_roles: string[] }>>`
      select u.id::text as id,
        coalesce(d.display_name,nullif(p.display_name,''),u.institutional_id,'Staff member') as name,
        u.status::text as status,
        coalesce((select array_agg(distinct r.key order by r.key) from public.user_roles ur
          join public.roles r on r.id=ur.role_id and r.tenant_id=ur.tenant_id
          where ur.user_id=u.id and ur.tenant_id=u.tenant_id and ur.status='active'
            and r.key=any(${TEACHING_ROLES}::text[])),'{}'::text[]) as teaching_roles
      from public.users u
      left join public.user_profiles p on p.user_id=u.id and p.tenant_id=u.tenant_id
      left join lateral (select display_name from public.directory_names(array[u.id]) limit 1) d on true
      where u.tenant_id=(select private.tenant_id()) and u.user_type='staff' and u.status in ('active','invited')
      order by 3,2 limit 1000`;
    return {
      rooms: rooms.map((room) => ({ id: room.id, code: room.code, name: room.name, building: room.building, capacity: room.capacity, roomType: room.room_type })),
      staff: staff
        .map((person) => ({ id: person.id, name: person.name, status: person.status, teachingRoles: person.teaching_roles }))
        .sort((a, b) => Number(b.teachingRoles.length > 0) - Number(a.teachingRoles.length > 0) || a.name.localeCompare(b.name)),
    };
  }));

  api.post("/admin/offerings/:id/sections", { schema: { params: IdParams, body: SectionBody } }, async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const offering = await tx.$queryRaw<{ status: string }[]>`
      select status::text as status from public.course_offerings
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id()) for update`;
    if (!offering[0]) throw new ApiError(404, "not_found", "Course offering not found in your university.");
    if (offering[0].status === "archived") throw new ApiError(409, "conflict", "An archived offering cannot get new sections.");
    const body = request.body;
    const taken = await tx.$queryRaw<{ id: string }[]>`
      select id::text as id from public.sections where offering_id=${request.params.id}::uuid
        and tenant_id=(select private.tenant_id()) and lower(code)=lower(${body.code}) limit 1`;
    if (taken[0]) throw new ApiError(409, "conflict", `This offering already has a section ${body.code}.`);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.sections (tenant_id,offering_id,code,kind,capacity,waitlist_capacity,group_code)
      values ((select private.tenant_id()),${request.params.id}::uuid,${body.code},${body.kind}::public.section_kind,
        ${body.capacity ?? null}::int,${body.waitlistCapacity ?? 0}::int,${body.groupCode?.trim() || null})
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to add sections to this offering.");
    return { id: rows[0].id };
  }));

  api.delete("/admin/sections/:id", { schema: { params: IdParams } }, async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const section = await lockSection(tx, request.params.id);
    if (section.dependents.length) {
      throw new ApiError(409, "conflict", `Section ${section.code} cannot be deleted because it has ${describe(section.dependents)}.`);
    }
    await keepPublishedOfferingScheduled(tx, section, { sectionId: section.id });
    const rows = await tx.$queryRaw<{ id: string }[]>`
      delete from public.sections where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to delete this section.");
    return { id: rows[0].id };
  }));

  api.post("/admin/sections/:id/meetings", { schema: { params: IdParams, body: MeetingBody } }, async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const body = request.body;
    if (body.startsAt >= body.endsAt) throw new ApiError(400, "invalid_request", "A meeting must end after it starts.");
    const section = await lockSection(tx, request.params.id);
    if (section.offering_status === "archived") throw new ApiError(409, "conflict", "An archived offering's timetable cannot change.");
    if (section.dependents.includes("students")) {
      throw new ApiError(409, "conflict", `Students are enrolled in section ${section.code}, so its meeting times cannot change here. Add a new section instead.`);
    }
    const own = await tx.$queryRaw<{ id: string }[]>`
      select id::text as id from public.section_meetings where section_id=${section.id}::uuid
        and tenant_id=(select private.tenant_id()) and day_of_week=${body.dayOfWeek}
        and starts_at<${body.endsAt}::time and ${body.startsAt}::time<ends_at limit 1`;
    if (own[0]) throw new ApiError(409, "conflict", `Section ${section.code} already meets at that time on ${DAYS[body.dayOfWeek]}.`);
    if (body.roomId) {
      const room = await tx.$queryRaw<{ code: string }[]>`
        select code from public.rooms where id=${body.roomId}::uuid and tenant_id=(select private.tenant_id())`;
      if (!room[0]) throw new ApiError(404, "not_found", "Room not found in your university.");
      const clash = await roomClash(tx, section.term_id, body.roomId, body.dayOfWeek, body.startsAt, body.endsAt);
      if (clash) throw new ApiError(409, "conflict", `Room ${room[0].code} is already booked then for ${clash.course_code} (${clash.section_code}).`);
    }
    const clash = await instructorClash(tx, section.term_id, section.id, [{ day: body.dayOfWeek, startsAt: body.startsAt, endsAt: body.endsAt }]);
    if (clash) throw new ApiError(409, "conflict", `${clash.who} already teaches ${clash.course_code} (${clash.section_code}) at that time.`);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      insert into public.section_meetings (tenant_id,section_id,offering_id,room_id,day_of_week,starts_at,ends_at,meeting_type)
      values ((select private.tenant_id()),${section.id}::uuid,${section.offering_id}::uuid,${body.roomId ?? null}::uuid,
        ${body.dayOfWeek},${body.startsAt}::time,${body.endsAt}::time,${body.meetingType})
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to change this section's timetable.");
    return { id: rows[0].id };
  }));

  api.delete("/admin/meetings/:id", { schema: { params: IdParams } }, async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const meeting = await tx.$queryRaw<{ section_id: string }[]>`
      select section_id::text as section_id from public.section_meetings
      where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())`;
    if (!meeting[0]) throw new ApiError(404, "not_found", "Meeting time not found in your university.");
    const section = await lockSection(tx, meeting[0].section_id);
    if (section.dependents.includes("students")) {
      throw new ApiError(409, "conflict", `Students are enrolled in section ${section.code}, so its meeting times cannot change here.`);
    }
    await keepPublishedOfferingScheduled(tx, section, { meetingId: request.params.id });
    const rows = await tx.$queryRaw<{ id: string }[]>`
      delete from public.section_meetings where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id())
      returning id::text as id`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You are not allowed to change this section's timetable.");
    return { id: rows[0].id };
  }));

  api.post("/admin/sections/:id/instructors", { schema: { params: IdParams, body: InstructorBody } }, async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const section = await lockSection(tx, request.params.id);
    const person = await tx.$queryRaw<{ id: string }[]>`
      select id::text as id from public.users where id=${request.body.userId}::uuid
        and tenant_id=(select private.tenant_id()) and user_type='staff' and status in ('active','invited')`;
    if (!person[0]) throw new ApiError(404, "not_found", "Active or invited staff account not found in your university.");
    const existing = await tx.$queryRaw<{ user_id: string }[]>`
      select user_id::text as user_id from public.section_instructors where section_id=${section.id}::uuid
        and user_id=${request.body.userId}::uuid and tenant_id=(select private.tenant_id())`;
    if (existing[0]) throw new ApiError(409, "conflict", `This person already teaches section ${section.code}.`);
    const slots = await tx.$queryRaw<Array<{ day: number; startsAt: string; endsAt: string }>>`
      select day_of_week::int as day,to_char(starts_at,'HH24:MI') as "startsAt",to_char(ends_at,'HH24:MI') as "endsAt"
      from public.section_meetings where section_id=${section.id}::uuid and tenant_id=(select private.tenant_id())`;
    // Check against the person's other sections: insert first so the shared check sees them here.
    await tx.$executeRaw`
      insert into public.section_instructors (section_id,user_id,tenant_id,role)
      values (${section.id}::uuid,${request.body.userId}::uuid,(select private.tenant_id()),
        ${request.body.role ?? "instructor"}::public.teaching_role)`;
    const clash = await instructorClash(tx, section.term_id, section.id, slots, request.body.userId);
    if (clash) throw new ApiError(409, "conflict", `${clash.who} already teaches ${clash.course_code} (${clash.section_code}) at one of this section's times.`);
    return { sectionId: section.id, userId: request.body.userId, role: request.body.role ?? "instructor" };
  }));

  api.delete("/admin/sections/:id/instructors/:userId", { schema: { params: InstructorParams } }, async (request) => request.withDb(async (tx) => {
    await requireSectionManager(tx);
    const section = await lockSection(tx, request.params.id);
    const rows = await tx.$queryRaw<{ user_id: string }[]>`
      delete from public.section_instructors where section_id=${section.id}::uuid
        and user_id=${request.params.userId}::uuid and tenant_id=(select private.tenant_id())
      returning user_id::text as user_id`;
    if (!rows[0]) throw new ApiError(404, "not_found", `That person does not teach section ${section.code}.`);
    return { sectionId: section.id, userId: rows[0].user_id };
  }));
};

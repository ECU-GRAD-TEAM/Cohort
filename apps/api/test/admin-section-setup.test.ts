import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, enrol, ownerQuery, type University } from "./support/db.ts";
import { addStaff, seedWithRegistrar } from "./support/registrar.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); await closeOwnerPool(); });

async function as(sub: string) {
  return { authorization: `Bearer ${await t.tokenFor(sub)}` };
}

/** A staff account that was invited but has not signed in yet, like most of ECU's teaching staff. */
async function addInvitedStaff(v: University, name: string) {
  const id = await addStaff(v, "teaching_assistant", name);
  await ownerQuery(`update public.users set status = 'invited' where id = $1`, [id]);
  return id;
}

type Setup = {
  offerings: Array<{ id: string; instructors: string[]; sections: Array<{
    id: string; code: string; kind: string; groupCode: string | null; capacity: number | null;
    meetings: Array<{ id: string; dayOfWeek: number; startsAt: string; endsAt: string; room: string | null }>;
    instructors: Array<{ userId: string; name: string; role: string; status: string }>;
  }> }>;
};

async function sectionsOf(headers: Record<string, string>, offeringId: string) {
  const response = await t.app.inject({ method: "GET", url: "/admin/registration-setup", headers });
  expect(response.statusCode).toBe(200);
  return (response.json() as Setup).offerings.find((offering) => offering.id === offeringId)!;
}

it("requires authentication for every section setup route", async () => {
  const id = randomUUID();
  const calls = [
    { method: "GET", url: "/admin/section-setup/options" },
    { method: "POST", url: `/admin/offerings/${id}/sections`, payload: { code: "L2", kind: "lecture" } },
    { method: "DELETE", url: `/admin/sections/${id}` },
    { method: "POST", url: `/admin/sections/${id}/meetings`, payload: { dayOfWeek: 1, startsAt: "09:00", endsAt: "10:00", meetingType: "lecture" } },
    { method: "DELETE", url: `/admin/meetings/${id}` },
    { method: "POST", url: `/admin/sections/${id}/instructors`, payload: { userId: id } },
    { method: "DELETE", url: `/admin/sections/${id}/instructors/${id}` },
  ] as const;
  for (const call of calls) {
    const response = await t.app.inject(call);
    expect(response.statusCode, `${call.method} ${call.url}`).toBe(401);
  }
});

it("lists rooms and teaching staff, including invited staff, but not students", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const invited = await addInvitedStaff(v, "Iman Invited");
  const response = await t.app.inject({ method: "GET", url: "/admin/section-setup/options", headers: await as(registrar) });
  expect(response.statusCode).toBe(200);
  const body = response.json();
  expect(body.rooms).toEqual([{ id: expect.any(String), code: "101", name: null, building: "B1", capacity: null, roomType: "lecture_hall" }]);
  const ids = body.staff.map((person: { id: string }) => person.id);
  expect(ids).toContain(v.users.teacher);
  expect(ids).toContain(invited);
  expect(ids).not.toContain(v.users.student);
  // Teaching staff come first, so the people who teach are at the top of the picker.
  expect(body.staff.slice(0, 2).map((person: { id: string }) => person.id).sort()).toEqual([v.users.teacher, invited].sort());
  expect(body.staff.find((person: { id: string }) => person.id === invited)).toEqual({
    id: invited, name: "Iman Invited", status: "invited", teachingRoles: ["teaching_assistant"],
  });
});

it("creates a section, schedules it without clashes, and assigns instructors", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);
  const invited = await addInvitedStaff(v, "Iman Invited");
  const [room] = await ownerQuery<{ id: string }>(`select id from public.rooms where tenant_id = $1`, [v.tenantId]);

  const created = await t.app.inject({
    method: "POST", url: `/admin/offerings/${v.offerings.ma101}/sections`, headers: admin,
    payload: { code: "LAB-G1", kind: "lab", capacity: 25, waitlistCapacity: 5, groupCode: "G1" },
  });
  expect(created.statusCode).toBe(200);
  const sectionId = created.json().id as string;

  const duplicate = await t.app.inject({
    method: "POST", url: `/admin/offerings/${v.offerings.ma101}/sections`, headers: admin, payload: { code: "lab-g1", kind: "lab" },
  });
  expect(duplicate.statusCode).toBe(409);
  expect(duplicate.json().error.message).toBe("This offering already has a section lab-g1.");

  const badCode = await t.app.inject({
    method: "POST", url: `/admin/offerings/${v.offerings.ma101}/sections`, headers: admin, payload: { code: "<b>", kind: "lab" },
  });
  expect(badCode.statusCode).toBe(400);

  const meeting = (payload: object) => t.app.inject({ method: "POST", url: `/admin/sections/${sectionId}/meetings`, headers: admin, payload });
  const backwards = await meeting({ dayOfWeek: 1, startsAt: "11:00", endsAt: "10:00", meetingType: "lab" });
  expect(backwards.statusCode).toBe(400);
  expect(backwards.json().error.message).toBe("A meeting must end after it starts.");

  // CS101 L1 is in room 101 on Sunday 09:05–10:30.
  const roomClash = await meeting({ dayOfWeek: 0, startsAt: "10:00", endsAt: "11:30", meetingType: "lab", roomId: room!.id });
  expect(roomClash.statusCode).toBe(409);
  expect(roomClash.json().error.message).toBe("Room 101 is already booked then for CS101 (L1).");

  const monday = await meeting({ dayOfWeek: 1, startsAt: "10:00", endsAt: "11:30", meetingType: "lab", roomId: room!.id });
  expect(monday.statusCode).toBe(200);
  const overlapsItself = await meeting({ dayOfWeek: 1, startsAt: "11:00", endsAt: "12:00", meetingType: "lab" });
  expect(overlapsItself.statusCode).toBe(409);

  const assign = (payload: object) => t.app.inject({ method: "POST", url: `/admin/sections/${sectionId}/instructors`, headers: admin, payload });
  expect((await assign({ userId: v.users.teacher })).statusCode).toBe(200);
  expect((await assign({ userId: v.users.teacher })).statusCode).toBe(409);
  const student = await assign({ userId: v.users.student });
  expect(student.statusCode).toBe(404);
  const ta = await assign({ userId: invited, role: "teaching_assistant" });
  expect(ta.statusCode).toBe(200);

  // The teacher already teaches CS101 on Sunday morning, so this section cannot meet then.
  const teacherClash = await meeting({ dayOfWeek: 0, startsAt: "09:30", endsAt: "10:00", meetingType: "lab" });
  expect(teacherClash.statusCode).toBe(409);
  expect(teacherClash.json().error.message).toBe("Tariq Teacher already teaches CS101 (L1) at that time.");

  const ma101 = await sectionsOf(admin, v.offerings.ma101);
  const lab = ma101.sections.find((section) => section.id === sectionId)!;
  expect(lab).toMatchObject({ code: "LAB-G1", kind: "lab", groupCode: "G1", capacity: 25 });
  expect(lab.meetings).toEqual([{ id: monday.json().id, dayOfWeek: 1, startsAt: "10:00", endsAt: "11:30", meetingType: "lab", roomId: room!.id, room: "B1 101" }]);
  expect(lab.instructors).toEqual([
    { userId: v.users.teacher, name: "Tariq Teacher", role: "instructor", status: "active" },
    { userId: invited, name: "Iman Invited", role: "teaching_assistant", status: "invited" },
  ]);
  expect(ma101.instructors).toEqual(["Iman Invited", "Tariq Teacher"]);

  const removed = await t.app.inject({ method: "DELETE", url: `/admin/sections/${sectionId}/instructors/${invited}`, headers: admin });
  expect(removed.statusCode).toBe(200);
  const removedAgain = await t.app.inject({ method: "DELETE", url: `/admin/sections/${sectionId}/instructors/${invited}`, headers: admin });
  expect(removedAgain.statusCode).toBe(404);

  expect((await t.app.inject({ method: "DELETE", url: `/admin/meetings/${monday.json().id}`, headers: admin })).statusCode).toBe(200);
  expect((await t.app.inject({ method: "DELETE", url: `/admin/sections/${sectionId}`, headers: admin })).statusCode).toBe(200);
  expect((await sectionsOf(admin, v.offerings.ma101)).sections.map((section) => section.code)).toEqual(["L1"]);
});

it("refuses an instructor who already teaches at one of the section's times", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);
  const meeting = await t.app.inject({
    method: "POST", url: `/admin/sections/${v.sections.ma101}/meetings`, headers: admin,
    payload: { dayOfWeek: 0, startsAt: "08:30", endsAt: "09:30", meetingType: "lecture" },
  });
  expect(meeting.statusCode).toBe(200);
  const assign = await t.app.inject({
    method: "POST", url: `/admin/sections/${v.sections.ma101}/instructors`, headers: admin, payload: { userId: v.users.teacher },
  });
  expect(assign.statusCode).toBe(409);
  expect(assign.json().error.message).toBe("Tariq Teacher already teaches CS101 (L1) at one of this section's times.");
  const [row] = await ownerQuery<{ count: number }>(
    `select count(*)::int as count from public.section_instructors where section_id = $1`, [v.sections.ma101]);
  expect(row!.count).toBe(0);
});

it("protects sections that students, attendance or published offerings depend on", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);
  const [meeting] = await ownerQuery<{ id: string }>(`select id from public.section_meetings where section_id = $1`, [v.sections.cs101]);

  // CS101 is published and L1 is its only scheduled section.
  const lastMeeting = await t.app.inject({ method: "DELETE", url: `/admin/meetings/${meeting!.id}`, headers: admin });
  expect(lastMeeting.statusCode).toBe(409);
  expect(lastMeeting.json().error.message).toMatch(/last scheduled section/);
  const lastSection = await t.app.inject({ method: "DELETE", url: `/admin/sections/${v.sections.cs101}`, headers: admin });
  expect(lastSection.statusCode).toBe(409);

  // A teacher's attendance session is invisible to the registrar but still protects the section.
  await ownerQuery(
    `insert into public.attendance_sessions (tenant_id, section_id, starts_at, ends_at, checkin_opens_at, checkin_closes_at, created_by)
     values ($1, $2, now(), now() + interval '1 hour', now(), now() + interval '15 minutes', $3)`,
    [v.tenantId, v.sections.ma101, v.users.teacher],
  );
  const attended = await t.app.inject({ method: "DELETE", url: `/admin/sections/${v.sections.ma101}`, headers: admin });
  expect(attended.statusCode).toBe(409);
  expect(attended.json().error.message).toBe("Section L1 cannot be deleted because it has attendance sessions.");

  await enrol(v, v.users.student, "cs101");
  const addMeeting = await t.app.inject({
    method: "POST", url: `/admin/sections/${v.sections.cs101}/meetings`, headers: admin,
    payload: { dayOfWeek: 3, startsAt: "09:00", endsAt: "10:00", meetingType: "lecture" },
  });
  expect(addMeeting.statusCode).toBe(409);
  expect(addMeeting.json().error.message).toMatch(/^Students are enrolled in section L1/);
  const busy = await t.app.inject({ method: "DELETE", url: `/admin/sections/${v.sections.cs101}`, headers: admin });
  expect(busy.statusCode).toBe(409);
  expect(busy.json().error.message).toBe("Section L1 cannot be deleted because it has enrolled students.");

  // Instructors can still change on a section with students.
  const assign = await t.app.inject({
    method: "POST", url: `/admin/sections/${v.sections.cs101}/instructors`, headers: admin, payload: { userId: registrar },
  });
  expect(assign.statusCode).toBe(200);
});

it("lets a published offering move its timetable once another section is scheduled", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);
  const [meeting] = await ownerQuery<{ id: string }>(`select id from public.section_meetings where section_id = $1`, [v.sections.cs101]);
  const created = await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.cs101}/sections`, headers: admin, payload: { code: "L2", kind: "lecture", capacity: 40 } });
  expect(created.statusCode).toBe(200);
  const scheduled = await t.app.inject({
    method: "POST", url: `/admin/sections/${created.json().id}/meetings`, headers: admin,
    payload: { dayOfWeek: 4, startsAt: "12:30", endsAt: "14:30", meetingType: "lecture" },
  });
  expect(scheduled.statusCode).toBe(200);
  expect((await t.app.inject({ method: "DELETE", url: `/admin/meetings/${meeting!.id}`, headers: admin })).statusCode).toBe(200);
});

it("offers only scheduled sections for enrolment and enrols students into new ones", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);
  const lab = await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/sections`, headers: admin, payload: { code: "LAB1", kind: "lab", capacity: 20 } });
  expect(lab.statusCode).toBe(200);

  const unscheduled = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.ma101}/status`, headers: admin, payload: { status: "published" } });
  expect(unscheduled.statusCode).toBe(409);

  const lecture = await t.app.inject({
    method: "POST", url: `/admin/sections/${v.sections.ma101}/meetings`, headers: admin,
    payload: { dayOfWeek: 2, startsAt: "08:30", endsAt: "10:30", meetingType: "lecture" },
  });
  expect(lecture.statusCode).toBe(200);
  expect((await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.ma101}/status`, headers: admin, payload: { status: "published" } })).statusCode).toBe(200);
  await ownerQuery(`update public.terms set status = 'registration' where id = $1`, [v.termId]);
  await ownerQuery(
    `with program as (
       insert into public.programs (tenant_id, department_id, code, name, degree_level)
       select c.tenant_id, c.department_id, 'BSC-CS', 'Computer Science', 'bachelor' from public.courses c where c.id = $2
       returning id, tenant_id)
     insert into public.student_programs (student_id, program_id, tenant_id) select $1, id, tenant_id from program`,
    [v.users.student, v.courses.ma101],
  );

  const options = await t.app.inject({ method: "GET", url: "/admin/enrollment-options", headers: admin });
  const ma101 = options.json().offerings.find((offering: { id: string }) => offering.id === v.offerings.ma101);
  expect(ma101.sections.map((section: { code: string }) => section.code)).toEqual(["L1"]);

  const unscheduledLab = await t.app.inject({
    method: "POST", url: "/admin/enrollments", headers: admin,
    payload: { studentId: v.users.student, offeringId: v.offerings.ma101, sectionIds: [v.sections.ma101, lab.json().id] },
  });
  expect(unscheduledLab.statusCode).toBeGreaterThanOrEqual(400);

  const enrolled = await t.app.inject({
    method: "POST", url: "/admin/enrollments", headers: admin,
    payload: { studentId: v.users.student, offeringId: v.offerings.ma101, sectionIds: [v.sections.ma101] },
  });
  expect(enrolled.statusCode, enrolled.body).toBe(200);
  expect(enrolled.json()).toMatchObject({ status: "enrolled", sections: ["L1"] });
});

it("limits section setup to academic managers with staff directory access in their own university", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const other = await seedWithRegistrar();
  const payload = { code: "L9", kind: "lecture" };

  for (const sub of [v.users.teacher, v.users.admin, v.users.student]) {
    const headers = await as(sub);
    expect((await t.app.inject({ method: "GET", url: "/admin/section-setup/options", headers })).statusCode).toBe(403);
    expect((await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/sections`, headers, payload })).statusCode).toBe(403);
    expect((await t.app.inject({ method: "DELETE", url: `/admin/sections/${v.sections.ma101}`, headers })).statusCode).toBe(403);
  }

  const outsider = await as(other.registrar);
  const foreignOffering = await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/sections`, headers: outsider, payload });
  expect(foreignOffering.statusCode).toBe(404);
  const foreignSection = await t.app.inject({ method: "DELETE", url: `/admin/sections/${v.sections.ma101}`, headers: outsider });
  expect(foreignSection.statusCode).toBe(404);
  const foreignStaff = await t.app.inject({
    method: "POST", url: `/admin/sections/${v.sections.ma101}/instructors`, headers: await as(registrar), payload: { userId: other.v.users.teacher },
  });
  expect(foreignStaff.statusCode).toBe(404);

  await ownerQuery(
    `delete from public.role_permissions rp using public.roles r
     where rp.role_id = r.id and r.tenant_id = $1 and r.key = 'it_officer' and rp.permission_key = 'users.manage'`,
    [v.tenantId],
  );
  const noDirectory = await t.app.inject({ method: "GET", url: "/admin/section-setup/options", headers: await as(registrar) });
  expect(noDirectory.statusCode).toBe(403);
  const setup = await t.app.inject({ method: "GET", url: "/admin/registration-setup", headers: await as(registrar) });
  expect(setup.json().permissions).toEqual({ canManage: true, canManageSections: false, canApproveGrading: false });
});

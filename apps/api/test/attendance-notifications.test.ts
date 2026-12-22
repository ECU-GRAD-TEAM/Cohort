import { afterAll, expect, it } from "vitest";
import { closeOwnerPool, ownerQuery, seedUniversity, type University } from "./support/db.ts";

afterAll(async () => { await closeOwnerPool(); });

async function session(u: University): Promise<string> {
  const [row] = await ownerQuery<{ id: string }>(
    `insert into public.attendance_sessions (tenant_id, section_id, starts_at, ends_at, checkin_opens_at, checkin_closes_at)
     values ($1, $2, '2026-12-20 09:00+00', '2026-12-20 10:30+00', '2026-12-20 08:55+00', '2026-12-20 09:30+00')
     returning id`,
    [u.tenantId, u.sections.cs101],
  );
  return row!.id;
}

const notificationsFor = (u: University, sub: string) => ownerQuery<{ category: string; severity: string; title: string; body: string; link: string }>(
  `select category, severity::text, title, body, link from public.notifications
   where tenant_id = $1 and user_id = $2 and category = 'attendance' order by created_at, title`,
  [u.tenantId, sub],
);

it("tells a student when they are marked absent, late or excused, but not for their own on-time check-in", async () => {
  const u = await seedUniversity();
  const s = await session(u);
  await ownerQuery(
    `insert into public.attendance_records (tenant_id, session_id, student_id, status, method)
     values ($1, $2, $3, 'present', 'qr'), ($1, $2, $4, 'absent', 'manual')`,
    [u.tenantId, s, u.users.student, u.users.classmate],
  );

  expect(await notificationsFor(u, u.users.student)).toEqual([]);
  expect(await notificationsFor(u, u.users.classmate)).toEqual([
    expect.objectContaining({
      severity: "warning", title: "Attendance: CS101 (absent)", link: "/attendance",
      body: expect.stringMatching(/^You were marked absent for CS101 on Sun 20 Dec 2026, \d\d:\d\d\.$/),
    }),
  ]);
});

it("tells a student when their record is corrected, and respects the attendance preference", async () => {
  const u = await seedUniversity();
  const s = await session(u);
  await ownerQuery(
    `insert into public.attendance_records (tenant_id, session_id, student_id, status, method)
     values ($1, $2, $3, 'present', 'qr'), ($1, $2, $4, 'present', 'qr')`,
    [u.tenantId, s, u.users.student, u.users.classmate],
  );
  await ownerQuery(
    `insert into public.notification_preferences (user_id, tenant_id, ui_preferences) values ($1, $2, '{"attendance": false}')`,
    [u.users.classmate, u.tenantId],
  );
  await ownerQuery(
    `update public.attendance_records set status = 'excused' where session_id = $1`,
    [s],
  );
  // Re-saving the same status is not a change.
  await ownerQuery(`update public.attendance_records set status = 'excused', note = 'Medical note' where session_id = $1`, [s]);

  expect(await notificationsFor(u, u.users.student)).toEqual([
    expect.objectContaining({
      severity: "info", title: "Attendance updated: CS101",
      body: expect.stringMatching(/was changed from present to excused\.$/),
    }),
  ]);
  expect(await notificationsFor(u, u.users.classmate)).toEqual([]);
});

import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, enrol, ownerQuery, seedUniversity } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  t = await createTestApp();
});

afterAll(async () => {
  await t.close();
  await closeOwnerPool();
});

const get = async (url: string, sub: string) =>
  t.app.inject({ method: "GET", url, headers: { authorization: `Bearer ${await t.tokenFor(sub)}` } });

it("asks for a token", async () => {
  for (const url of ["/me/gpa", "/me/overview"]) {
    expect((await t.app.inject({ method: "GET", url })).statusCode).toBe(401);
  }
});

it("gives a new student an empty overview and no GPA records", async () => {
  const u = await seedUniversity();

  const overview = await get("/me/overview", u.users.student);
  expect(overview.statusCode).toBe(200);
  expect(overview.json()).toEqual({
    attendance: { totalSessions: 0, attendedSessions: 0, percentage: null },
    activeCourses: 0,
    registeredCreditHours: 0,
    upcomingExams: [],
    academicDates: [],
  });

  const gpa = await get("/me/gpa", u.users.student);
  expect(gpa.statusCode).toBe(200);
  expect(gpa.json()).toEqual({ records: [] });
});

it("counts the courses a student is enrolled in and lists upcoming academic dates as ISO dates", async () => {
  const u = await seedUniversity();
  await enrol(u, u.users.student, "cs101");
  await enrol(u, u.users.student, "cs201", { status: "waitlisted", meetings: false });
  await ownerQuery(
    `insert into public.academic_calendar_events (tenant_id, term_id, kind, title, starts_on, ends_on, location)
     values ($1, $2, 'final_exam', 'Final exams', '2099-01-10', '2099-01-20', 'Main Building'),
            ($1, null, 'holiday', 'Last year''s holiday', '2000-01-01', '2000-01-02', null)`,
    [u.tenantId, u.termId],
  );

  const r = await get("/me/overview", u.users.student);
  expect(r.statusCode).toBe(200);
  const body = r.json();
  // A waitlisted course is not a registered one.
  expect(body.activeCourses).toBe(1);
  expect(body.registeredCreditHours).toBe(3.5);
  expect(body.academicDates).toEqual([
    { id: expect.any(String), title: "Final exams", kind: "final_exam", startsOn: "2099-01-10",
      endsOn: "2099-01-20", location: "Main Building" },
  ]);
});

it("lists a student's course results with the status the course record shows", async () => {
  const u = await seedUniversity();
  await enrol(u, u.users.student, "cs101");
  await enrol(u, u.users.student, "cs201", { status: "dropped", meetings: false });
  await enrol(u, u.users.student, "ma101", { status: "waitlisted", meetings: false });

  const r = await get("/me/grades", u.users.student);
  expect(r.statusCode).toBe(200);
  const results = r.json().courseResults as { course: { code: string }; status: string; creditHours: number }[];
  expect(results.map((c) => [c.course.code, c.status, c.creditHours]).sort()).toEqual([
    ["CS101", "enrolled", 3.5],
    ["CS201", "withdrawn", 3],
  ]);
});

it("shows no one another student's overview or course results", async () => {
  const u = await seedUniversity();
  await enrol(u, u.users.student, "cs101");

  const overview = await get("/me/overview", u.users.classmate);
  expect(overview.json().activeCourses).toBe(0);
  const grades = await get("/me/grades", u.users.classmate);
  expect(grades.json().courseResults).toEqual([]);
});

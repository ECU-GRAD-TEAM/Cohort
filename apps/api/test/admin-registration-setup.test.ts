import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, enrol, ownerQuery, seedUniversity, type University } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); await closeOwnerPool(); });

async function as(sub: string) {
  return { authorization: `Bearer ${await t.tokenFor(sub)}` };
}

/** A staff account holding one university-scope role, e.g. `it_officer` (registrar) or `president`. */
async function addStaff(v: University, role: string, name: string): Promise<string> {
  const id = randomUUID();
  await ownerQuery(
    `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at)
     values ($1, $2, $3::jsonb, $4::jsonb, now())`,
    [id, `${role}-${id.slice(0, 8)}@cohort.test`, JSON.stringify({ tenant_id: v.tenantId, user_type: "staff" }),
      JSON.stringify({ full_name: name })],
  );
  await ownerQuery(
    `insert into public.user_roles (user_id, role_id, tenant_id, assignment_status, starts_at)
     select $1, r.id, r.tenant_id, 'active', now() from public.roles r where r.tenant_id = $2 and r.key = $3`,
    [id, v.tenantId, role],
  );
  return id;
}

/**
 * A university with a registrar: an `it_officer`. New universities start with no permission
 * mappings, so the role is given the academic, enrolment and directory permissions that ECU's
 * `it_officer` holds in production.
 */
async function seedWithRegistrar(options?: Parameters<typeof seedUniversity>[0]) {
  const v = await seedUniversity(options);
  await ownerQuery(
    `insert into public.role_permissions (role_id, tenant_id, permission_key)
     select r.id, r.tenant_id, p.key from public.roles r
     cross join (values ('academic.manage'), ('enrollment.manage'), ('users.manage')) as p(key)
     where r.tenant_id = $1 and r.key = 'it_officer'`,
    [v.tenantId],
  );
  return { v, registrar: await addStaff(v, "it_officer", "Rana Registrar") };
}

/** Puts MA101 (a draft) under an active grading policy that its 30/70 midterm and final satisfy. */
async function adoptPolicy(v: University) {
  const policy = await ownerQuery<{ id: string }>(
    `insert into public.grading_policies (tenant_id, name, status, total_weight, configurable_remainder_weight, effective_from)
     values ($1, 'Standard', 'active', 100, 0, current_date - 1) returning id`,
    [v.tenantId],
  );
  await ownerQuery(
    `insert into public.grading_policy_component_rules (tenant_id, grading_policy_id, category, required_count, required_weight)
     values ($1, $2, 'midterm', 1, 30), ($1, $2, 'final_exam', 1, 70)`,
    [v.tenantId, policy[0]!.id],
  );
  await ownerQuery(`update public.course_offerings set grading_policy_id = $2 where id = $1`, [v.offerings.ma101, policy[0]!.id]);
  await ownerQuery(
    `insert into public.section_instructors (section_id, user_id, tenant_id) values ($1, $2, $3)`,
    [v.sections.ma101, v.users.teacher, v.tenantId],
  );
}

it("requires authentication for every registration setup route", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const calls = [
    { method: "GET", url: "/admin/registration-setup" },
    { method: "PATCH", url: `/admin/terms/${id}`, payload: { status: "registration" } },
    { method: "PATCH", url: `/admin/offerings/${id}/status`, payload: { status: "published" } },
    { method: "PATCH", url: `/admin/sections/${id}`, payload: { capacity: 30 } },
    { method: "POST", url: `/admin/offerings/${id}/grading-review`, payload: { approved: true } },
    { method: "GET", url: "/teaching/grading-setup?code=CS101" },
    { method: "POST", url: `/teaching/offerings/${id}/grading-setup/submit` },
  ] as const;
  for (const call of calls) {
    const response = await t.app.inject(call);
    expect(response.statusCode, `${call.method} ${call.url}`).toBe(401);
  }
});

it("validates registration setup payloads before database access", async () => {
  const headers = await as("00000000-0000-4000-8000-000000000002");
  const id = "00000000-0000-4000-8000-000000000001";
  const bad = [
    { method: "PATCH", url: `/admin/terms/${id}`, payload: {} },
    { method: "PATCH", url: `/admin/terms/${id}`, payload: { status: "open" } },
    { method: "PATCH", url: `/admin/terms/${id}`, payload: { registrationOpensAt: "tomorrow" } },
    { method: "PATCH", url: `/admin/offerings/${id}/status`, payload: { status: "archived" } },
    { method: "PATCH", url: `/admin/sections/${id}`, payload: { capacity: -1 } },
    { method: "PATCH", url: `/admin/sections/not-a-uuid`, payload: { capacity: 10 } },
    { method: "POST", url: `/admin/offerings/${id}/grading-review`, payload: { approved: false } },
  ] as const;
  for (const call of bad) {
    const response = await t.app.inject({ ...call, headers });
    expect(response.statusCode, `${call.method} ${call.url} ${JSON.stringify(call.payload)}`).toBe(400);
  }
});

it("lets an academic manager open a term's registration window so its offerings become enrollable", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);

  const before = await t.app.inject({ method: "GET", url: "/admin/enrollment-options", headers: admin });
  expect(before.statusCode).toBe(200);
  expect(before.json().offerings).toEqual([]);

  const setup = await t.app.inject({ method: "GET", url: "/admin/registration-setup", headers: admin });
  expect(setup.statusCode).toBe(200);
  const body = setup.json();
  expect(body.permissions).toEqual({ canManage: true, canApproveGrading: false });
  const term = body.terms.find((row: { id: string }) => row.id === v.termId);
  expect(term.status).toBe("planned");
  const cs101 = body.offerings.find((row: { id: string }) => row.id === v.offerings.cs101);
  expect(cs101).toMatchObject({ courseCode: "CS101", status: "published", gradingStatus: "draft", gradingApprovalRequired: false, instructors: ["Tariq Teacher"] });
  expect(cs101.sections).toEqual([{ id: v.sections.cs101, code: "L1", kind: "lecture", capacity: 30, waitlistCapacity: 0, enrolled: 0 }]);

  const opens = new Date(Date.now() - 3600_000).toISOString();
  const closes = new Date(Date.now() + 7 * 86400_000).toISOString();
  const open = await t.app.inject({
    method: "PATCH", url: `/admin/terms/${v.termId}`, headers: admin,
    payload: { status: "registration", registrationOpensAt: opens, registrationClosesAt: closes },
  });
  expect(open.statusCode).toBe(200);

  const after = await t.app.inject({ method: "GET", url: "/admin/enrollment-options", headers: admin });
  expect(after.json().offerings.map((row: { courseCode: string }) => row.courseCode).sort()).toEqual(["CS101", "CS201"]);
});

it("rejects a registration window that closes before it opens", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const response = await t.app.inject({
    method: "PATCH", url: `/admin/terms/${v.termId}`, headers: await as(registrar),
    payload: { registrationClosesAt: new Date(Date.now() - 3 * 86400_000).toISOString() },
  });
  expect(response.statusCode).toBe(400);
  expect(response.json().error.message).toBe("Registration must close after it opens.");
});

it("publishes and unpublishes offerings and guards ones with students", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);

  const publish = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.ma101}/status`, headers: admin, payload: { status: "published" } });
  expect(publish.statusCode).toBe(200);
  expect(publish.json()).toEqual({ id: v.offerings.ma101, status: "published" });

  await enrol(v, v.users.student, "cs101");
  const unpublishBusy = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.cs101}/status`, headers: admin, payload: { status: "draft" } });
  expect(unpublishBusy.statusCode).toBe(409);

  const unpublish = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.cs201}/status`, headers: admin, payload: { status: "draft" } });
  expect(unpublish.statusCode).toBe(200);

  await ownerQuery(`delete from public.sections where id = $1`, [v.sections.cs201]);
  const noSection = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.cs201}/status`, headers: admin, payload: { status: "published" } });
  expect(noSection.statusCode).toBe(409);
});

it("sets section capacity but never below the students already enrolled", async () => {
  const { v, registrar } = await seedWithRegistrar();
  const admin = await as(registrar);
  await enrol(v, v.users.student, "cs101");
  await enrol(v, v.users.classmate, "cs101");

  const tooLow = await t.app.inject({ method: "PATCH", url: `/admin/sections/${v.sections.cs101}`, headers: admin, payload: { capacity: 1 } });
  expect(tooLow.statusCode).toBe(409);

  const update = await t.app.inject({ method: "PATCH", url: `/admin/sections/${v.sections.cs101}`, headers: admin, payload: { capacity: 40, waitlistCapacity: 5 } });
  expect(update.statusCode).toBe(200);
  expect(update.json()).toEqual({ id: v.sections.cs101, capacity: 40, waitlistCapacity: 5 });

  const unlimited = await t.app.inject({ method: "PATCH", url: `/admin/sections/${v.sections.cs101}`, headers: admin, payload: { capacity: null } });
  expect(unlimited.json()).toMatchObject({ capacity: null, waitlistCapacity: 5 });
});

it("keeps registration setup changes to academic managers", async () => {
  const { v } = await seedWithRegistrar();
  const other = await seedWithRegistrar();
  const teacher = await as(v.users.teacher);
  const student = await as(v.users.student);

  expect((await t.app.inject({ method: "GET", url: "/admin/registration-setup", headers: student })).statusCode).toBe(403);
  // The IT administrator runs systems, not the academic catalogue.
  expect((await t.app.inject({ method: "PATCH", url: `/admin/terms/${v.termId}`, headers: await as(v.users.admin), payload: { status: "registration" } })).statusCode).toBe(403);
  expect((await t.app.inject({ method: "PATCH", url: `/admin/terms/${v.termId}`, headers: teacher, payload: { status: "registration" } })).statusCode).toBe(403);
  expect((await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.ma101}/status`, headers: teacher, payload: { status: "published" } })).statusCode).toBe(403);
  expect((await t.app.inject({ method: "PATCH", url: `/admin/sections/${v.sections.cs101}`, headers: teacher, payload: { capacity: 5 } })).statusCode).toBe(403);

  // Another university's admin cannot see or change these rows.
  const outsider = await as(other.registrar);
  expect((await t.app.inject({ method: "PATCH", url: `/admin/terms/${v.termId}`, headers: outsider, payload: { status: "registration" } })).statusCode).toBe(404);
  expect((await t.app.inject({ method: "PATCH", url: `/admin/sections/${v.sections.cs101}`, headers: outsider, payload: { capacity: 5 } })).statusCode).toBe(404);
  const rows = await ownerQuery<{ status: string; capacity: number }>(
    `select t.status::text as status, s.capacity from public.terms t, public.sections s where t.id = $1 and s.id = $2`,
    [v.termId, v.sections.cs101],
  );
  expect(rows[0]).toEqual({ status: "planned", capacity: 30 });
});

it("runs the grading approval workflow before an offering under a policy can be published", async () => {
  const { v, registrar } = await seedWithRegistrar();
  await adoptPolicy(v);
  const president = await addStaff(v, "president", "Pat President");
  const admin = await as(registrar);
  const teacher = await as(v.users.teacher);
  const leader = await as(president);

  const blocked = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.ma101}/status`, headers: admin, payload: { status: "published" } });
  expect(blocked.statusCode).toBe(422);
  expect(blocked.json().error.message).toMatch(/must be approved/);

  const mine = await t.app.inject({ method: "GET", url: "/teaching/grading-setup?code=MA101", headers: teacher });
  expect(mine.statusCode).toBe(200);
  expect(mine.json().offerings).toEqual([expect.objectContaining({
    id: v.offerings.ma101, status: "draft", gradingStatus: "draft", latestReview: null,
    policy: { name: "Standard", configurableRemainderWeight: 0 },
    components: [{ name: "Midterm", category: "midterm", weight: 30 }, { name: "Final", category: "final_exam", weight: 70 }],
  })]);
  // A teacher sees only the offerings they teach.
  expect((await t.app.inject({ method: "GET", url: "/teaching/grading-setup?code=CS201", headers: teacher })).json().offerings).toEqual([]);

  const submit = await t.app.inject({ method: "POST", url: `/teaching/offerings/${v.offerings.ma101}/grading-setup/submit`, headers: teacher });
  expect(submit.statusCode).toBe(200);
  expect(submit.json().status).toBe("submitted");

  // Only university leadership reviews; the registrar cannot.
  expect((await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/grading-review`, headers: admin, payload: { approved: true } })).statusCode).toBe(403);

  const queue = await t.app.inject({ method: "GET", url: "/admin/registration-setup", headers: leader });
  expect(queue.statusCode).toBe(200);
  expect(queue.json().permissions).toEqual({ canManage: false, canApproveGrading: true });
  const pending = queue.json().offerings.find((row: { id: string }) => row.id === v.offerings.ma101);
  expect(pending).toMatchObject({ gradingStatus: "submitted", gradingApprovalRequired: true, latestReview: { version: 1, status: "submitted", submittedBy: "Tariq Teacher" } });
  expect(pending.latestReview.components).toHaveLength(2);

  const changes = await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/grading-review`, headers: leader, payload: { approved: false, notes: "Add a coursework component." } });
  expect(changes.statusCode).toBe(200);
  expect(changes.json().status).toBe("changes_requested");

  const resubmit = await t.app.inject({ method: "POST", url: `/teaching/offerings/${v.offerings.ma101}/grading-setup/submit`, headers: teacher });
  expect(resubmit.statusCode).toBe(200);
  const approve = await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/grading-review`, headers: leader, payload: { approved: true } });
  expect(approve.statusCode).toBe(200);

  const again = await t.app.inject({ method: "POST", url: `/admin/offerings/${v.offerings.ma101}/grading-review`, headers: leader, payload: { approved: true } });
  expect(again.statusCode).toBe(422);

  const publish = await t.app.inject({ method: "PATCH", url: `/admin/offerings/${v.offerings.ma101}/status`, headers: admin, payload: { status: "published" } });
  expect(publish.statusCode).toBe(200);
  const reviewed = await t.app.inject({ method: "GET", url: "/teaching/grading-setup?code=MA101", headers: teacher });
  expect(reviewed.json().offerings[0]).toMatchObject({ status: "published", gradingStatus: "approved", latestReview: { version: 2, status: "approved" } });
});

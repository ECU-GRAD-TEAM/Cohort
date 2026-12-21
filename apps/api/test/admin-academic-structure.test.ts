import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it("requires authentication to read the academic structure", async () => {
  const response = await t.app.inject({ method: "GET", url: "/admin/academic-structure" });
  expect(response.statusCode).toBe(401);
});

it("requires authentication to create a department", async () => {
  const response = await t.app.inject({
    method: "POST", url: "/admin/departments",
    payload: { code: "CS", name: "Computer Science", facultyId: "00000000-0000-4000-8000-000000000001" },
  });
  expect(response.statusCode).toBe(401);
});

it("validates department payloads before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST", url: "/admin/departments",
    headers: { authorization: `Bearer ${token}` },
    payload: { code: "C", name: "Computer Science", facultyId: "not-a-uuid" },
  });
  expect(response.statusCode).toBe(400);
});

it("requires authentication to create an academic course", async () => {
  const response = await t.app.inject({
    method: "POST", url: "/admin/courses",
    payload: { code: "CS401", title: "Algorithms", creditHours: 3, departmentId: "00000000-0000-4000-8000-000000000001", facultyId: null },
  });
  expect(response.statusCode).toBe(401);
});

it("requires exactly one academic owner for a course before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST", url: "/admin/courses",
    headers: { authorization: `Bearer ${token}` },
    payload: { code: "CS401", title: "Algorithms", creditHours: 3, departmentId: null, facultyId: null },
  });
  expect(response.statusCode).toBe(400);
});

it("validates faculty identifiers before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "PATCH", url: "/admin/faculties/not-a-uuid",
    headers: { authorization: `Bearer ${token}` },
    payload: { code: "ENG", name: "Engineering" },
  });
  expect(response.statusCode).toBe(400);
});

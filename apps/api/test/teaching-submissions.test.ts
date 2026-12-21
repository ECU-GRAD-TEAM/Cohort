import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it("requires authentication to list teaching submissions", async () => {
  const response = await t.app.inject({ method: "GET", url: "/teaching/submissions" });
  expect(response.statusCode).toBe(401);
});

it("requires authentication to save a draft grade", async () => {
  const response = await t.app.inject({
    method: "POST",
    url: "/teaching/submissions/00000000-0000-4000-8000-000000000001/grade-draft",
    payload: { score: 8, feedback: "Reviewed" },
  });
  expect(response.statusCode).toBe(401);
});

it("validates the grade-draft request before reaching the database", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST",
    url: "/teaching/submissions/not-a-uuid/grade-draft",
    headers: { authorization: `Bearer ${token}` },
    payload: { score: -1, extra: "not allowed" },
  });
  expect(response.statusCode).toBe(400);
});

it("requires authentication to decide an AI grading suggestion", async () => {
  const response = await t.app.inject({
    method: "PATCH",
    url: "/teaching-staff-ai/grade-suggestions/00000000-0000-4000-8000-000000000001",
    payload: { status: "accepted" },
  });
  expect(response.statusCode).toBe(401);
});

it("validates AI grading decision identifiers and status", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "PATCH",
    url: "/teaching-staff-ai/grade-suggestions/not-a-uuid",
    headers: { authorization: `Bearer ${token}` },
    payload: { status: "published" },
  });
  expect(response.statusCode).toBe(400);
});

it("requires authentication to publish a draft grade", async () => {
  const response = await t.app.inject({
    method: "PATCH",
    url: "/teaching/grade-entries/00000000-0000-4000-8000-000000000001/publish",
  });
  expect(response.statusCode).toBe(401);
});

it("validates the grade entry identifier before publication", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "PATCH",
    url: "/teaching/grade-entries/not-a-uuid/publish",
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.statusCode).toBe(400);
});

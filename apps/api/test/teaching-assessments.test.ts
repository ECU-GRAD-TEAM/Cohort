import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it("requires authentication to list assessments", async () => {
  const response = await t.app.inject({ method: "GET", url: "/teaching/assessments" });
  expect(response.statusCode).toBe(401);
});

it("requires authentication to create an assessment draft", async () => {
  const response = await t.app.inject({ method: "POST", url: "/teaching/assessments", payload: {} });
  expect(response.statusCode).toBe(401);
});

it("validates draft creation before reaching the database", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST",
    url: "/teaching/assessments",
    headers: { authorization: `Bearer ${token}` },
    payload: {
      offeringId: "00000000-0000-4000-8000-000000000003",
      kind: "quiz",
      delivery: "online",
      title: "Bad dates",
      opensAt: "2026-12-20T12:00:00Z",
      dueAt: "2026-12-19T12:00:00Z",
      unexpected: true,
    },
  });
  expect(response.statusCode).toBe(400);
});

it("validates question types and required reference answers before reaching the database", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST",
    url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/questions",
    headers: { authorization: `Bearer ${token}` },
    payload: { stem: "Explain the idea", type: "mcq_single", points: 1, referenceAnswer: "" },
  });
  expect(response.statusCode).toBe(400);
});

it("requires authentication to change assessment status", async () => {
  const response = await t.app.inject({
    method: "PATCH",
    url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/status",
    payload: { status: "published" },
  });
  expect(response.statusCode).toBe(401);
});


it("requires authentication to release assessment grades", async () => {
  const response = await t.app.inject({ method: "POST", url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/release-grades", payload: {} });
  expect(response.statusCode).toBe(401);
});

it("validates grade release scheduling input before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "POST", url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/release-grades", headers: { authorization: `Bearer ${token}` }, payload: { releaseAt: "not-a-date", unexpected: true } });
  expect(response.statusCode).toBe(400);
});


it("rejects multiple-choice questions with invalid correct option identifiers", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "POST", url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/questions",
    headers: { authorization: `Bearer ${token}` }, payload: { stem: "Pick a correct answer", type: "mcq_single", points: 1,
      options: [{ id: "a", text: "Option A" }, { id: "b", text: "Option B" }], correctOptions: ["c"] } });
  expect(response.statusCode).toBe(400);
});

it("requires a true or false answer key for true-false questions", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "POST", url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/questions",
    headers: { authorization: `Bearer ${token}` }, payload: { stem: "The statement is true", type: "true_false", points: 1, correctOptions: ["maybe"] } });
  expect(response.statusCode).toBe(400);
});


it("requires authentication to inspect draft grades for approval", async () => {
  const response = await t.app.inject({ method: "GET", url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/draft-grades" });
  expect(response.statusCode).toBe(401);
});


it("requires a review token before grade release can be requested", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "POST", url: "/teaching/assessments/00000000-0000-4000-8000-000000000003/release-grades",
    headers: { authorization: `Bearer ${token}` }, payload: { reviewToken: "stale" } });
  expect(response.statusCode).toBe(400);
});

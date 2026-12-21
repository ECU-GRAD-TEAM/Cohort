import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it("requires authentication to list published student assessments", async () => {
  const response = await t.app.inject({ method: "GET", url: "/me/assessments" });
  expect(response.statusCode).toBe(401);
});

it("requires authentication to start an assessment attempt", async () => {
  const response = await t.app.inject({
    method: "POST",
    url: "/me/assessments/00000000-0000-4000-8000-000000000003/attempts",
  });
  expect(response.statusCode).toBe(401);
});

it("validates attempt identifiers before reaching the database", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST",
    url: "/me/assessments/not-a-uuid/attempts",
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.statusCode).toBe(400);
});

it("requires authentication to read an assessment attempt", async () => {
  const response = await t.app.inject({
    method: "GET",
    url: "/me/assessment-attempts/00000000-0000-4000-8000-000000000003",
  });
  expect(response.statusCode).toBe(401);
});

it("validates answer saves before reaching the database", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "PATCH",
    url: "/me/assessment-attempts/00000000-0000-4000-8000-000000000003/answers/not-a-uuid",
    headers: { authorization: `Bearer ${token}` },
    payload: { responseText: "answer", unexpected: true },
  });
  expect(response.statusCode).toBe(400);
});

it("requires authentication to submit an assessment attempt", async () => {
  const response = await t.app.inject({
    method: "POST",
    url: "/me/assessment-attempts/00000000-0000-4000-8000-000000000003/submit",
  });
  expect(response.statusCode).toBe(401);
});


it("rejects malformed structured multiple-choice answers before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "PATCH", url: "/me/assessment-attempts/00000000-0000-4000-8000-000000000003/answers/00000000-0000-4000-8000-000000000004",
    headers: { authorization: `Bearer ${token}` }, payload: { response: { selected: "a" } } });
  expect(response.statusCode).toBe(400);
});

it("requires exactly one response format when saving an answer", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "PATCH", url: "/me/assessment-attempts/00000000-0000-4000-8000-000000000003/answers/00000000-0000-4000-8000-000000000004",
    headers: { authorization: `Bearer ${token}` }, payload: { responseText: "written", response: "a" } });
  expect(response.statusCode).toBe(400);
});


it("requires authentication for personalized assessment feedback", async () => {
  const response = await t.app.inject({ method: "POST", url: "/me/assessment-feedback", payload: { courseId: "00000000-0000-4000-8000-000000000003", language: "en" } });
  expect(response.statusCode).toBe(401);
});

it("validates the course and language for personalized assessment feedback before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({ method: "POST", url: "/me/assessment-feedback", headers: { authorization: `Bearer ${token}` }, payload: { courseId: "bad", language: "fr" } });
  expect(response.statusCode).toBe(400);
});

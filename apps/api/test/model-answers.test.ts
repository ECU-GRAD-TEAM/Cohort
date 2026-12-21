import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, ownerQuery, seedUniversity, type University } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
let u: University;
let assessmentId: string;
let questionId: string;
let server: Server;
// What the stand-in model-answer service sends back for the next request.
let nextBody = "";

beforeAll(async () => {
  [t, u] = await Promise.all([createTestApp(), seedUniversity()]);
  await ownerQuery(
    `insert into public.model_versions (tenant_id, provider, model_name, version, purpose, status)
     values ($1, 'google', 'gemini-test', '1', 'grading', 'active')`,
    [u.tenantId],
  );
  assessmentId = (await ownerQuery<{ id: string }>(
    `insert into public.assessments (tenant_id, offering_id, kind, delivery, title)
     values ($1, $2, 'quiz', 'online', 'Quiz 2') returning id`,
    [u.tenantId, u.offerings.cs101],
  ))[0]!.id;
  questionId = (await ownerQuery<{ id: string }>(
    `insert into public.questions (tenant_id, course_id, type, stem) values ($1, $2, 'essay', 'Explain speedup.') returning id`,
    [u.tenantId, u.courses.cs101],
  ))[0]!.id;
  await ownerQuery(
    `insert into public.assessment_questions (tenant_id, assessment_id, question_id, points) values ($1, $2, $3, 5)`,
    [u.tenantId, assessmentId, questionId],
  );
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const payload = JSON.parse(raw) as { questions: { question_id: string }[] };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ answers: payload.questions.map((q) => ({ question_id: q.question_id, body: nextBody })) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.AI_INTERNAL_KEY = "test-internal-key";
});

afterAll(async () => {
  delete process.env.AI_SERVICE_URL;
  delete process.env.AI_INTERNAL_KEY;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await t.close();
  await closeOwnerPool();
});

const generate = async () =>
  t.app.inject({
    method: "POST",
    url: "/teaching-staff-ai/model-answers/generate",
    headers: { authorization: `Bearer ${await t.tokenFor(u.users.teacher)}` },
    payload: { assessmentId },
  });

it("saves generated answers as AI-generated drafts awaiting approval", async () => {
  nextBody = "Speedup is the serial time divided by the parallel time, step by step.";
  const response = await generate();
  expect(response.statusCode).toBe(200);
  const rows = await ownerQuery<{ origin: string; body: string; approved_at: Date | null }>(
    `select origin::text as origin, body, approved_at from public.model_answers where assessment_id = $1`,
    [assessmentId],
  );
  expect(rows).toEqual([{ origin: "ai_generated", body: nextBody, approved_at: null }]);
});

it("replaces the unapproved AI draft when answers are generated again", async () => {
  nextBody = "A second draft: speedup S = T1 / Tp, worked through for each case.";
  const response = await generate();
  expect(response.statusCode).toBe(200);
  const rows = await ownerQuery<{ origin: string; body: string }>(
    `select origin::text as origin, body from public.model_answers where assessment_id = $1`,
    [assessmentId],
  );
  expect(rows).toEqual([{ origin: "ai_generated", body: nextBody }]);
});

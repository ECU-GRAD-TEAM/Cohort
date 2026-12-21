import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, enrol, ownerQuery, seedUniversity, type University } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
let u: University;
let assessmentId: string;
let server: Server;
// The analysis service forbids unknown fields, like the real one (pydantic extra="forbid").
const ASSESSMENT_KEYS = ["assessment_id", "average_percentage", "course_code", "course_title", "graded_submissions",
  "questions", "students_count", "title"];

beforeAll(async () => {
  [t, u] = await Promise.all([createTestApp(), seedUniversity()]);
  const enrollment = await enrol(u, u.users.student, "cs101");
  assessmentId = (await ownerQuery<{ id: string }>(
    `insert into public.assessments (tenant_id, offering_id, kind, delivery, title)
     values ($1, $2, 'quiz', 'online', 'Quiz 2') returning id`,
    [u.tenantId, u.offerings.cs101],
  ))[0]!.id;
  const questionId = (await ownerQuery<{ id: string }>(
    `insert into public.questions (tenant_id, course_id, type, stem) values ($1, $2, 'essay', 'Explain speedup.') returning id`,
    [u.tenantId, u.courses.cs101],
  ))[0]!.id;
  await ownerQuery(
    `insert into public.assessment_questions (tenant_id, assessment_id, question_id, points) values ($1, $2, $3, 5)`,
    [u.tenantId, assessmentId, questionId],
  );
  await ownerQuery(
    `insert into public.grade_entries
       (tenant_id, enrollment_id, student_id, offering_id, component_id, assessment_id, score, max_score, status)
     values ($1, $2, $3, $4, $5, $6, 6, 10, 'published')`,
    [u.tenantId, enrollment, u.users.student, u.offerings.cs101, u.components.cs101.midterm, assessmentId],
  );
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const payload = JSON.parse(raw) as { assessments: Record<string, unknown>[] };
      res.setHeader("content-type", "application/json");
      if (payload.assessments.some((item) => JSON.stringify(Object.keys(item).sort()) !== JSON.stringify(ASSESSMENT_KEYS))) {
        res.statusCode = 422;
        res.end(JSON.stringify({ detail: "Extra inputs are not permitted" }));
        return;
      }
      res.end(JSON.stringify({
        summary: "Students found the speedup calculation hard.",
        topic_insights: [{ topic: "Speedup", assessment_ids: [payload.assessments[0]!.assessment_id], learning_gap: "Mixes up serial and parallel time.",
          recommendation: "Work one Amdahl example in class.", priority: "high" }],
        limitations: [],
      }));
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

it("sends the analysis service only the fields it accepts and keeps the offering in the reply", async () => {
  const response = await t.app.inject({
    method: "POST",
    url: "/teaching-staff-ai/performance-analysis",
    headers: { authorization: `Bearer ${await t.tokenFor(u.users.teacher)}` },
    payload: {},
  });
  expect(response.statusCode, response.body).toBe(200);
  const body = response.json() as { assessments: { assessment_id: string; offering_id: string }[]; topic_insights: { evidence: { offering_id: string }[] }[] };
  expect(body.assessments).toMatchObject([{ assessment_id: assessmentId, offering_id: u.offerings.cs101 }]);
  expect(body.topic_insights[0]!.evidence[0]!.offering_id).toBe(u.offerings.cs101);
});

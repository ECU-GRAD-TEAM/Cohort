import type { FastifyPluginAsync } from "fastify";
import { createHash } from "node:crypto";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const AssessmentFields = z.object({
  offeringId: z.string().uuid(),
  sectionId: z.string().uuid().nullable().optional(),
  kind: z.enum(["assignment", "quiz", "midterm", "final_exam", "project", "lab"]),
  delivery: z.enum(["online", "in_hall", "upload"]),
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().max(10000).nullable().optional(),
  opensAt: z.string().datetime({ offset: true }).nullable().optional(),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  closesAt: z.string().datetime({ offset: true }).nullable().optional(),
  timeLimitMinutes: z.number().int().positive().max(1440).nullable().optional(),
  maxAttempts: z.number().int().positive().max(20).default(1),
  maxScore: z.number().finite().positive().max(100000).nullable().optional(),
  aiAssistance: z.enum(["allowed", "hints_only", "disabled"]).default("hints_only"),
}).strict();
const AssessmentInput = AssessmentFields.superRefine((value, ctx) => {
  const opens = value.opensAt ? Date.parse(value.opensAt) : null;
  const due = value.dueAt ? Date.parse(value.dueAt) : null;
  const closes = value.closesAt ? Date.parse(value.closesAt) : null;
  if (opens !== null && due !== null && due <= opens) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "Due date must be after opening." });
  if (due !== null && closes !== null && closes < due) ctx.addIssue({ code: "custom", path: ["closesAt"], message: "Closing time cannot precede the due date." });
});
const DraftInput = AssessmentFields.omit({ offeringId: true }).superRefine((value, ctx) => {
  const opens = value.opensAt ? Date.parse(value.opensAt) : null;
  const due = value.dueAt ? Date.parse(value.dueAt) : null;
  const closes = value.closesAt ? Date.parse(value.closesAt) : null;
  if (opens !== null && due !== null && due <= opens) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "Due date must be after opening." });
  if (due !== null && closes !== null && closes < due) ctx.addIssue({ code: "custom", path: ["closesAt"], message: "Closing time cannot precede the due date." });
});
const StatusInput = z.object({ status: z.enum(["published", "closed"]) }).strict();
const ReleaseGradesInput = z.object({
  reviewToken: z.string().regex(/^[a-f0-9]{64}$/),
  releaseAt: z.string().datetime({ offset: true }).optional(),
}).strict();
type GradeReviewSnapshotRow = { id: string; grade_snapshot: unknown };
const gradeReviewToken = (rows: GradeReviewSnapshotRow[]) => createHash("sha256").update(JSON.stringify(
  rows.map((row) => ({ id: row.id, snapshot: row.grade_snapshot })).sort((left, right) => left.id.localeCompare(right.id))
)).digest("hex");

const QuestionInput = z.object({
  stem: z.string().trim().min(5).max(5000),
  type: z.enum(["mcq_single", "mcq_multi", "true_false", "short_answer", "essay", "problem", "programming"]),
  points: z.number().finite().positive().max(100000),
  referenceAnswer: z.string().trim().max(10000).optional().default(""),
  options: z.array(z.object({ id: z.enum(["a", "b", "c", "d"]), text: z.string().trim().min(1).max(500) }).strict()).max(4).optional().default([]),
  correctOptions: z.array(z.string().min(1).max(5)).max(4).optional().default([]),
  explanation: z.string().trim().max(5000).optional().default(""),
}).strict().superRefine((value, ctx) => {
  if (value.type === "mcq_single" || value.type === "mcq_multi") {
    const ids: string[] = value.options.map((option) => option.id);
    if (ids.length < 2 || new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "Provide two to four uniquely identified options." });
    }
    if (value.correctOptions.length < 1 || (value.type === "mcq_single" && value.correctOptions.length !== 1)
      || value.correctOptions.some((id) => !ids.includes(id))) {
      ctx.addIssue({ code: "custom", path: ["correctOptions"], message: "Select valid correct option(s)." });
    }
  } else if (value.type === "true_false") {
    if (value.correctOptions.length !== 1 || !["true", "false"].includes(value.correctOptions[0] ?? "")) {
      ctx.addIssue({ code: "custom", path: ["correctOptions"], message: "Choose True or False as the correct answer." });
    }
  } else if (!value.referenceAnswer) {
    ctx.addIssue({ code: "custom", path: ["referenceAnswer"], message: "A reference answer is required for written-response questions." });
  }
});

type AssessmentRow = {
  id: string; offering_id: string; section_id: string | null; kind: string; delivery: string;
  title: string; instructions: string | null; opens_at: Date | null; due_at: Date | null;
  closes_at: Date | null; time_limit_minutes: number | null; max_attempts: number;
  max_score: number | null; ai_assistance: string; status: string; question_count: number;
  course_code: string; course_title: string; term_code: string | null;
  can_release_grades: boolean; draft_grade_count: number; grades_released_at: Date | null;
};

export const teachingAssessmentRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/teaching/assessments", async (request) => {
    const [assessments, offerings] = await request.withDb(async (tx) => {
      const items = await tx.$queryRaw<AssessmentRow[]> `
        select a.id, a.offering_id, a.section_id, a.kind::text as kind, a.delivery::text as delivery,
          a.title, a.instructions, a.opens_at, a.due_at, a.closes_at, a.time_limit_minutes,
          a.max_attempts, a.max_score::float8 as max_score, a.ai_assistance::text as ai_assistance,
          a.status::text as status, a.grades_released_at,
          private.has_permission_for_offering('grades.manage', a.offering_id) as can_release_grades,
          (select count(*)::int from public.grade_entries ge where ge.assessment_id=a.id and ge.tenant_id=a.tenant_id and ge.status='draft') as draft_grade_count,
          (select count(*)::int from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id) as question_count,
          c.code as course_code, c.title as course_title, t.code as term_code
        from public.assessments a
        join public.course_offerings o on o.id=a.offering_id and o.tenant_id=a.tenant_id
        join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
        left join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
        where a.tenant_id=private.tenant_id()
          and (private.teaches_offering(a.offering_id) or private.has_permission_for_offering('grades.manage', a.offering_id))
        order by a.updated_at desc limit 200
      `;
      const assigned = await tx.$queryRaw<{ id: string; course_code: string; course_title: string; term_code: string | null }[]> `
        select distinct o.id, c.code as course_code, c.title as course_title, t.code as term_code
        from public.course_offerings o
        join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
        left join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
        where o.tenant_id=private.tenant_id() and private.teaches_offering(o.id)
        order by c.code, t.code
      `;
      return [items, assigned] as const;
    });
    return {
      offerings: offerings.map((o) => ({ id: o.id, courseCode: o.course_code, courseTitle: o.course_title, termCode: o.term_code })),
      assessments: assessments.map((a) => ({
        id: a.id, offeringId: a.offering_id, sectionId: a.section_id, kind: a.kind, delivery: a.delivery,
        title: a.title, instructions: a.instructions, opensAt: a.opens_at?.toISOString() ?? null,
        dueAt: a.due_at?.toISOString() ?? null, closesAt: a.closes_at?.toISOString() ?? null,
        timeLimitMinutes: a.time_limit_minutes, maxAttempts: a.max_attempts, maxScore: a.max_score,
        aiAssistance: a.ai_assistance, status: a.status, questionCount: a.question_count,
        courseCode: a.course_code, courseTitle: a.course_title, termCode: a.term_code,
        canReleaseGrades: a.can_release_grades, draftGradeCount: a.draft_grade_count,
        gradesReleasedAt: a.grades_released_at?.toISOString() ?? null,
      })),
    };
  });

  api.post("/teaching/assessments", { schema: { body: AssessmentInput } }, async (request, reply) => {
    const input = request.body;
    const created = await request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]> `
        insert into public.assessments
          (tenant_id, offering_id, section_id, kind, delivery, title, instructions, opens_at, due_at,
           closes_at, time_limit_minutes, max_attempts, max_score, ai_assistance, status, created_by)
        select private.tenant_id(), o.id, ${input.sectionId ?? null}::uuid, ${input.kind}::public.assessment_kind,
          ${input.delivery}::public.assessment_delivery, ${input.title}, ${input.instructions ?? null},
          ${input.opensAt ? new Date(input.opensAt) : null}::timestamptz,
          ${input.dueAt ? new Date(input.dueAt) : null}::timestamptz,
          ${input.closesAt ? new Date(input.closesAt) : null}::timestamptz,
          ${input.timeLimitMinutes ?? null}, ${input.maxAttempts}, ${input.maxScore ?? null},
          ${input.aiAssistance}::public.ai_assistance_mode, 'draft', auth.uid()
        from public.course_offerings o
        where o.id=${input.offeringId}::uuid and o.tenant_id=private.tenant_id()
          and private.teaches_offering(o.id)
          and (${input.sectionId ?? null}::uuid is null or exists (
            select 1 from public.sections s where s.id=${input.sectionId ?? null}::uuid
              and s.offering_id=o.id and s.tenant_id=o.tenant_id
          ))
        returning id
      `;
      if (!rows[0]) throw new ApiError(404, "not_found", "Assigned course offering or section not found.");
      return rows[0];
    });
    return reply.code(201).send({ id: created.id, status: "draft" });
  });

  api.patch("/teaching/assessments/:id", { schema: { params: IdParams, body: DraftInput } }, async (request) => {
    const input = request.body;
    const updated = await request.withDb((tx) => tx.$queryRaw<{ id: string }[]> `
      update public.assessments a set
        section_id=${input.sectionId ?? null}::uuid, kind=${input.kind}::public.assessment_kind,
        delivery=${input.delivery}::public.assessment_delivery, title=${input.title},
        instructions=${input.instructions ?? null}, opens_at=${input.opensAt ? new Date(input.opensAt) : null}::timestamptz,
        due_at=${input.dueAt ? new Date(input.dueAt) : null}::timestamptz,
        closes_at=${input.closesAt ? new Date(input.closesAt) : null}::timestamptz,
        time_limit_minutes=${input.timeLimitMinutes ?? null}, max_attempts=${input.maxAttempts},
        max_score=${input.maxScore ?? null}, ai_assistance=${input.aiAssistance}::public.ai_assistance_mode
      where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
        and a.status='draft' and private.teaches_offering(a.offering_id)
        and (${input.sectionId ?? null}::uuid is null or exists (
          select 1 from public.sections s where s.id=${input.sectionId ?? null}::uuid
            and s.offering_id=a.offering_id and s.tenant_id=a.tenant_id
        ))
      returning a.id
    `);
    if (!updated[0]) throw new ApiError(404, "not_found", "Draft assessment not found or not assigned to you.");
    return { saved: true, id: updated[0].id, status: "draft" };
  });

  api.post("/teaching/assessments/:id/questions", { schema: { params: IdParams, body: QuestionInput } }, async (request, reply) => {
    const input = request.body;
    const result = await request.withDb(async (tx) => {
      const assessment = await tx.$queryRaw<{ tenant_id: string; course_id: string; max_score: number | null; current_points: number }[]> `
        select a.tenant_id, o.course_id, a.max_score::float8 as max_score,
          (select coalesce(sum(aq.points), 0)::float8 from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id) as current_points
        from public.assessments a
        join public.course_offerings o on o.id=a.offering_id and o.tenant_id=a.tenant_id
        where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
          and a.status='draft' and private.teaches_offering(a.offering_id)
        for update of a
      `;
      if (!assessment[0]) throw new ApiError(404, "not_found", "Draft assessment not found or not assigned to you.");
      if (assessment[0].max_score !== null && assessment[0].current_points + input.points > assessment[0].max_score) {
        throw new ApiError(400, "invalid_request", "Question points would exceed the assessment maximum score.");
      }
      const choiceQuestion = input.type === "mcq_single" || input.type === "mcq_multi" || input.type === "true_false";
      const optionMap = input.type === "true_false"
        ? { true: "True", false: "False" }
        : Object.fromEntries(input.options.map((option) => [option.id, option.text]));
      const content = choiceQuestion ? { options: optionMap } : {};
      const answerKey = input.type === "true_false" || input.type === "mcq_single"
        ? input.correctOptions[0]
        : input.type === "mcq_multi" ? [...input.correctOptions].sort() : input.referenceAnswer;
      const created = await tx.$queryRaw<{ id: string }[]> `
        insert into public.questions (tenant_id, course_id, type, stem, content, default_points, origin, status, created_by)
        values (${assessment[0].tenant_id}::uuid, ${assessment[0].course_id}::uuid,
          ${input.type}::public.question_type, ${input.stem}, ${JSON.stringify(content)}::jsonb, ${input.points},
          'teacher', 'approved', auth.uid())
        returning id
      `;
      if (!created[0]) throw new ApiError(500, "internal", "The question could not be created.");
      await tx.$executeRaw`
        insert into public.question_answer_keys (question_id, tenant_id, answer, explanation)
        values (${created[0].id}::uuid, ${assessment[0].tenant_id}::uuid,
          ${JSON.stringify(answerKey)}::jsonb, nullif(${input.explanation}, ''))
      `;
      const attached = await tx.$queryRaw<{ id: string }[]> `
        insert into public.assessment_questions (tenant_id, assessment_id, question_id, position, points)
        select ${assessment[0].tenant_id}::uuid, a.id, ${created[0].id}::uuid,
          coalesce((select max(position)+1 from public.assessment_questions where assessment_id=a.id and tenant_id=a.tenant_id), 0),
          ${input.points}
        from public.assessments a
        where a.id=${request.params.id}::uuid and a.status='draft'
        returning id
      `;
      if (!attached[0]) throw new ApiError(409, "conflict", "The assessment changed before the question could be attached.");
      return { questionId: created[0].id, assessmentQuestionId: attached[0].id };
    });
    return reply.code(201).send(result);
  });

  api.get("/teaching/assessments/:id/draft-grades", { schema: { params: IdParams } }, async (request) => {
    return request.withDb(async (tx) => {
      const permission = await tx.$queryRaw<{ can_release: boolean }[]>`
        select private.has_permission_for_offering('grades.manage', a.offering_id) as can_release
        from public.assessments a where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
      `;
      if (!permission[0]) throw new ApiError(404, "not_found", "Assessment not found in your university.");
      if (!permission[0].can_release) throw new ApiError(403, "forbidden", "The grades.manage permission is required for this offering.");
      const [grades, totals] = await Promise.all([
        tx.$queryRaw<{ grade_id: string; student_name: string; student_reference: string | null; score: number; max_score: number; feedback: string | null; source: string; created_at: Date; grade_snapshot: unknown }[]>`
          select grade_id::text as grade_id, student_name, student_reference, score::float8 as score, max_score::float8 as max_score,
            feedback, source, created_at, grade_snapshot from private.assessment_draft_grades(${request.params.id}::uuid)
        `,
        tx.$queryRaw<{ count: number }[]>`
          select count(*)::int as count from public.grade_entries
          where tenant_id=private.tenant_id() and assessment_id=${request.params.id}::uuid and status='draft'
        `,
      ]);
      const total = totals[0]?.count ?? 0;
      const truncated = total > grades.length;
      const reviewToken = truncated ? null : gradeReviewToken(grades.map((grade) => ({ id: grade.grade_id, grade_snapshot: grade.grade_snapshot })));
      return { grades: grades.map((grade) => ({ id: grade.grade_id, studentName: grade.student_name, studentReference: grade.student_reference,
        score: grade.score, maxScore: grade.max_score, feedback: grade.feedback, source: grade.source,
        createdAt: grade.created_at.toISOString() })), total, truncated, reviewToken };
    });
  });

  api.post("/teaching/assessments/:id/release-grades", { schema: { params: IdParams, body: ReleaseGradesInput } }, async (request) => {
    return request.withDb(async (tx) => {
      const found = await tx.$queryRaw<{
        id: string; status: string; can_release: boolean; grades_released_at: Date | null; has_ungraded: boolean;
      }[]>`
        select a.id, a.status::text as status,
          private.has_permission_for_offering('grades.manage', a.offering_id) as can_release,
          a.grades_released_at,
          private.assessment_has_ungraded_submissions(a.id) as has_ungraded
        from public.assessments a
        where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
        for update of a
      `;
      const assessment = found[0];
      if (!assessment) throw new ApiError(404, "not_found", "Assessment not found in your university.");
      if (!assessment.can_release) throw new ApiError(403, "forbidden", "The grades.manage permission is required for this offering.");
      if (assessment.status !== "closed") throw new ApiError(409, "conflict", "Close the assessment before releasing its grades.");
      if (assessment.has_ungraded) throw new ApiError(409, "conflict", "Grade every submitted attempt before releasing this assessment's results.");

      const lockedDrafts = await tx.$queryRaw<GradeReviewSnapshotRow[]>`
        select ge.id::text as id, to_jsonb(ge) as grade_snapshot
        from public.grade_entries ge
        where ge.tenant_id=private.tenant_id() and ge.assessment_id=${request.params.id}::uuid and ge.status='draft'
        order by ge.id for update of ge
      `;
      const draftCount = lockedDrafts.length;
      if (draftCount < 1) throw new ApiError(409, "conflict", "There are no draft grades waiting for release.");
      if (gradeReviewToken(lockedDrafts) !== request.body.reviewToken) {
        throw new ApiError(409, "conflict", "Draft grades changed after review. Reload and review the updated grades before releasing.");
      }

      const published = await tx.$queryRaw<{ id: string }[]>`
        update public.grade_entries set status='published'
        where tenant_id=private.tenant_id() and assessment_id=${request.params.id}::uuid and status='draft'
        returning id
      `;
      if (published.length !== draftCount) throw new ApiError(409, "conflict", "The draft grade set changed while release was being processed. Reload and review it again.");

      const releaseAt = assessment.grades_released_at ?? (request.body.releaseAt ? new Date(request.body.releaseAt) : new Date());
      const released = await tx.$queryRaw<{ grades_released_at: Date }[]>`
        update public.assessments set grades_released_at=coalesce(grades_released_at, ${releaseAt}::timestamptz)
        where id=${request.params.id}::uuid and tenant_id=private.tenant_id()
        returning grades_released_at
      `;
      if (!released[0]) throw new ApiError(409, "conflict", "The assessment release time could not be saved.");
      return { id: request.params.id, publishedCount: published.length,
        gradesReleasedAt: released[0].grades_released_at.toISOString(),
        scheduled: released[0].grades_released_at.getTime() > Date.now() };
    });
  });

  api.patch("/teaching/assessments/:id/status", { schema: { params: IdParams, body: StatusInput } }, async (request) => {
    const { status } = request.body;
    return request.withDb(async (tx) => {
      const found = await tx.$queryRaw<{ id: string; status: string; question_count: number; max_score: number | null; question_points: number | null; grades_released_at: Date | null }[]> `
        select a.id, a.status::text as status,
          (select count(*)::int from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id) as question_count,
          a.max_score::float8 as max_score, a.grades_released_at,
          (select sum(aq.points)::float8 from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id) as question_points
        from public.assessments a
        where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
          and private.teaches_offering(a.offering_id)
        for update
      `;
      const assessment = found[0];
      if (!assessment) throw new ApiError(404, "not_found", "Assessment not found or not assigned to you.");
      if (status === "published") {
        if (assessment.status !== "draft" && assessment.status !== "closed") {
          throw new ApiError(409, "conflict", "Only draft or closed assessments can be published or reopened.");
        }
        const maximum = assessment.max_score ?? assessment.question_points;
        if (assessment.status === "closed" && assessment.grades_released_at !== null) {
          throw new ApiError(409, "conflict", "An assessment cannot be reopened after grade release.");
        }
        if (assessment.question_count < 1 || maximum === null || maximum <= 0 ||
            (assessment.max_score !== null && assessment.question_points !== null && assessment.question_points > assessment.max_score)) {
          throw new ApiError(409, "conflict", "Add at least one question and a valid maximum score before publishing.");
        }
      } else if (assessment.status !== "published") {
        throw new ApiError(409, "conflict", "Only published assessments can be closed.");
      }
      const changed = await tx.$queryRaw<{ id: string }[]> `
        update public.assessments set status=${status}::public.assessment_status
        where id=${request.params.id}::uuid and tenant_id=private.tenant_id()
        returning id
      `;
      if (!changed[0]) throw new ApiError(409, "conflict", "Assessment status changed before this action completed.");
      return { id: changed[0].id, status, reopened: status === "published" && assessment.status === "closed" };
    });
  });
};

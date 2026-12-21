import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const AnswerParams = z.object({ id: z.string().uuid(), answerId: z.string().uuid() }).strict();
const AnswerInput = z.object({
  responseText: z.string().max(10000).optional(),
  response: z.union([z.string().max(100), z.array(z.string().min(1).max(10)).max(8)]).optional(),
}).strict().refine((value) => (value.responseText !== undefined) !== (value.response !== undefined), {
  message: "Provide either responseText or a structured response.",
});


const LearningFeedbackBody = z.object({ courseId: z.string().uuid(), language: z.enum(["en", "ar"]).default("en") }).strict();
const LearningFeedbackResponse = z.object({
  summary: z.string().min(5).max(1200),
  recurring_weaknesses: z.array(z.object({
    topic: z.string().min(2).max(160), evidence_ids: z.array(z.string().uuid()).min(2).max(20),
    rationale: z.string().min(5).max(900), action: z.string().min(5).max(900), material_ids: z.array(z.string().uuid()).max(8),
  }).strict()).max(8),
  next_steps: z.array(z.object({ action: z.string().min(5).max(900), reason: z.string().min(5).max(900), evidence_ids: z.array(z.string().uuid()).min(1).max(20), material_ids: z.array(z.string().uuid()).max(8) }).strict()).max(8),
  limitations: z.array(z.string().min(5).max(500)).max(8),
}).strict();

type AssessmentRow = {
  id: string; offering_id: string; section_id: string | null; title: string; kind: string;
  delivery: string; instructions: string | null; opens_at: Date | null; due_at: Date | null;
  closes_at: Date | null; time_limit_minutes: number | null; max_attempts: number;
  max_score: number | null; attempts_used: number; active_submission_id: string | null;
  question_count: number; course_code: string; course_title: string;
};

export const studentAssessmentRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/me/assessments", async (request) => {
    const rows = await request.withDb((tx) => tx.$queryRaw<AssessmentRow[]> `
      select a.id, a.offering_id, a.section_id, a.title, a.kind::text as kind, a.delivery::text as delivery,
        a.instructions, a.opens_at, a.due_at, a.closes_at, a.time_limit_minutes, a.max_attempts,
        a.max_score::float8 as max_score,
        (select count(*)::int from public.submissions s where s.assessment_id=a.id and s.student_id=auth.uid()) as attempts_used,
        (select s.id from public.submissions s where s.assessment_id=a.id and s.student_id=auth.uid() and s.status='in_progress' limit 1) as active_submission_id,
        (select count(*)::int from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id) as question_count,
        c.code as course_code, c.title as course_title
      from public.assessments a
      join public.course_offerings o on o.id=a.offering_id and o.tenant_id=a.tenant_id
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      where a.tenant_id=private.tenant_id() and a.status='published'
        and private.enrolled_in_offering(a.offering_id)
        and (a.section_id is null or private.enrolled_in_section(a.section_id))
      order by a.due_at asc nulls last, a.opens_at asc nulls last
      limit 200
    `);
    return { assessments: rows.map((a) => ({
      id: a.id, offeringId: a.offering_id, sectionId: a.section_id, title: a.title, kind: a.kind,
      delivery: a.delivery, instructions: a.instructions, opensAt: a.opens_at?.toISOString() ?? null,
      dueAt: a.due_at?.toISOString() ?? null, closesAt: a.closes_at?.toISOString() ?? null,
      timeLimitMinutes: a.time_limit_minutes, maxAttempts: a.max_attempts, maxScore: a.max_score,
      attemptsUsed: a.attempts_used, activeSubmissionId: a.active_submission_id,
      questionCount: a.question_count, courseCode: a.course_code, courseTitle: a.course_title,
    })) };
  });

  api.post("/me/assessments/:id/attempts", { schema: { params: IdParams } }, async (request) => {
    const rows = await request.withDb((tx) => tx.$queryRaw<{ id: string; attempt_no: number; deadline_at: Date | null; status: string }[]> `
      select s.id, s.attempt_no, s.deadline_at, s.status::text as status
      from public.start_attempt(${request.params.id}::uuid) s
    `);
    if (!rows[0]) throw new ApiError(404, "not_found", "Assessment could not be started.");
    return { id: rows[0].id, attemptNo: rows[0].attempt_no, deadlineAt: rows[0].deadline_at?.toISOString() ?? null, status: rows[0].status };
  });

  api.get("/me/assessment-attempts/:id", { schema: { params: IdParams } }, async (request) => {
    const result = await request.withDb(async (tx) => {
      const attempts = await tx.$queryRaw<{ id: string; assessment_id: string; attempt_no: number; status: string; deadline_at: Date | null; title: string; instructions: string | null; max_score: number | null }[]> `
        select s.id, s.assessment_id, s.attempt_no, s.status::text as status, s.deadline_at,
          a.title, a.instructions, a.max_score::float8 as max_score
        from public.submissions s
        join public.assessments a on a.id=s.assessment_id and a.tenant_id=s.tenant_id
        where s.id=${request.params.id}::uuid and s.student_id=auth.uid()
          and s.tenant_id=private.tenant_id()
      `;
      if (!attempts[0]) return null;
      const answers = await tx.$queryRaw<{
        id: string; question_id: string; position: number; response_text: string | null; response: unknown;
        stem: string; question_type: string; content: unknown; points: number;
        score_points: number | null; score_feedback: string | null; is_correct: boolean | null;
        explanation: string | null;
      }[]> `
        select sa.id, sa.question_id, sa.position, sa.response_text, sa.response, q.stem,
          q.type::text as question_type, q.content, aq.points::float8 as points,
          score.points::float8 as score_points, score.feedback as score_feedback,
          score.is_correct, answer_key.explanation
        from public.submission_answers sa
        join public.questions q on q.id=sa.question_id and q.tenant_id=sa.tenant_id
        join public.assessment_questions aq on aq.id=sa.assessment_question_id and aq.tenant_id=sa.tenant_id
        left join public.answer_scores score on score.submission_answer_id=sa.id and score.tenant_id=sa.tenant_id
        left join public.question_answer_keys answer_key on answer_key.question_id=q.id and answer_key.tenant_id=q.tenant_id
        where sa.submission_id=${request.params.id}::uuid and sa.tenant_id=private.tenant_id()
        order by sa.position
      `;
      return { attempt: attempts[0], answers };
    });
    if (!result) throw new ApiError(404, "not_found", "Assessment attempt not found.");
    return {
      attempt: {
        id: result.attempt.id, assessmentId: result.attempt.assessment_id, attemptNo: result.attempt.attempt_no,
        status: result.attempt.status, deadlineAt: result.attempt.deadline_at?.toISOString() ?? null,
        title: result.attempt.title, instructions: result.attempt.instructions, maxScore: result.attempt.max_score,
      },
      answers: result.answers.map((a) => ({
        id: a.id, questionId: a.question_id, position: a.position, responseText: a.response_text, response: a.response,
        stem: a.stem, type: a.question_type, content: a.content, points: a.points,
        scorePoints: a.score_points, feedback: a.score_feedback, isCorrect: a.is_correct,
        explanation: a.explanation,
      })),
    };
  });

  api.patch("/me/assessment-attempts/:id/answers/:answerId", { schema: { params: AnswerParams, body: AnswerInput } }, async (request) => {
    const saved = await request.withDb(async (tx) => {
      const question = await tx.$queryRaw<{ type: string; content: Record<string, unknown> | null }[]>`
        select q.type::text as type, q.content
        from public.submission_answers sa
        join public.questions q on q.id=sa.question_id and q.tenant_id=sa.tenant_id
        where sa.id=${request.params.answerId}::uuid and sa.submission_id=${request.params.id}::uuid
          and sa.tenant_id=private.tenant_id()
          and exists (select 1 from public.submissions s where s.id=sa.submission_id
            and s.tenant_id=sa.tenant_id and s.student_id=auth.uid() and s.status='in_progress')
          and private.owns_open_submission(sa.submission_id)
        for update of sa
      `;
      if (!question[0]) throw new ApiError(409, "conflict", "This answer can no longer be saved. The attempt may have expired or been submitted.");
      const choiceType = ["mcq_single", "mcq_multi", "true_false"].includes(question[0].type);
      if (choiceType !== (request.body.response !== undefined)) {
        throw new ApiError(400, "invalid_request", choiceType
          ? "This question requires a structured option selection."
          : "This question requires a written response.");
      }
      if (choiceType) {
        const optionMap = question[0].content?.options;
        const validIds = optionMap && typeof optionMap === "object" && !Array.isArray(optionMap)
          ? Object.keys(optionMap) : [];
        const selected = Array.isArray(request.body.response) ? request.body.response : [request.body.response as string];
        const unanswered = question[0].type === "mcq_multi" ? selected.length === 0 : selected.length === 1 && selected[0] === "";
        if ((question[0].type === "mcq_multi") !== Array.isArray(request.body.response)
          || (!unanswered && selected.some((id) => !validIds.includes(id))) || new Set(selected).size !== selected.length
          || (question[0].type !== "mcq_multi" && selected.length !== 1)) {
          throw new ApiError(400, "invalid_request", "Select only valid options for this question.");
        }
      }
      const serialized = JSON.stringify(request.body.response !== undefined ? request.body.response : request.body.responseText);
      return tx.$queryRaw<{ id: string }[]>`
        update public.submission_answers sa
        set response_text=${request.body.responseText ?? null},
            response=${serialized}::jsonb, saved_at=now()
        where sa.id=${request.params.answerId}::uuid and sa.submission_id=${request.params.id}::uuid
          and sa.tenant_id=private.tenant_id() and private.owns_open_submission(sa.submission_id)
        returning sa.id
      `;
    });
    if (!saved[0]) throw new ApiError(409, "conflict", "This answer can no longer be saved. The attempt may have expired or been submitted.");
    return { saved: true, answerId: saved[0].id };
  });


  api.post("/me/assessment-feedback", { schema: { body: LearningFeedbackBody } }, async (request) => {
    const courseRows = await request.withDb((tx) => tx.$queryRaw<{ id: string; code: string; title: string; description: string | null }[]>`
      select c.id::text as id, c.code, c.title, c.description
      from public.courses c
      where c.id=${request.body.courseId}::uuid and c.tenant_id=private.tenant_id()
        and exists (select 1 from public.course_offerings co where co.course_id=c.id and co.tenant_id=c.tenant_id
          and private.enrolled_in_offering(co.id))
      limit 1
    `);
    if (!courseRows[0]) throw new ApiError(404, "not_found", "Course not found in your enrolled courses.");

    const [rawResults, materials] = await request.withDb(async (tx) => Promise.all([
      tx.$queryRaw<{
        evidence_id: string; assessment_title: string; attempt_no: number; submitted_at: Date;
        question: string; question_type: string; question_content: Record<string, unknown> | null;
        response_text: string | null; response: unknown; score: number; max_score: number;
        is_correct: boolean | null; feedback: string | null; explanation: string | null; rubric_feedback: unknown;
      }[]>`
        select sa.id::text as evidence_id, a.title as assessment_title, s.attempt_no, s.submitted_at,
          q.stem as question, q.type::text as question_type, q.content as question_content,
          sa.response_text, sa.response, score.points::float8 as score, aq.points::float8 as max_score,
          score.is_correct, score.feedback, answer_key.explanation,
          coalesce(rubric_feedback.items, '[]'::jsonb) as rubric_feedback
        from public.submissions s
        join public.assessments a on a.id=s.assessment_id and a.tenant_id=s.tenant_id
        join public.course_offerings co on co.id=a.offering_id and co.tenant_id=a.tenant_id
        join public.submission_answers sa on sa.submission_id=s.id and sa.tenant_id=s.tenant_id
        join public.assessment_questions aq on aq.id=sa.assessment_question_id and aq.tenant_id=sa.tenant_id
        join public.questions q on q.id=sa.question_id and q.tenant_id=sa.tenant_id
        join public.answer_scores score on score.submission_answer_id=sa.id and score.tenant_id=sa.tenant_id
        left join public.question_answer_keys answer_key on answer_key.question_id=q.id and answer_key.tenant_id=q.tenant_id
        left join lateral (
          select jsonb_agg(jsonb_build_object('criterion', rc.title, 'points', rs.points::float8,
            'maxPoints', rc.max_points::float8, 'feedback', rs.comment) order by rc.position) as items
          from public.rubric_scores rs
          join public.rubric_criteria rc on rc.id=rs.criterion_id and rc.tenant_id=rs.tenant_id
          where rs.submission_answer_id=sa.id and rs.tenant_id=sa.tenant_id
        ) rubric_feedback on true
        where s.student_id=auth.uid() and s.tenant_id=private.tenant_id()
          and s.status in ('submitted','graded') and a.grades_released_at<=now()
          and co.course_id=${request.body.courseId}::uuid and private.enrolled_in_offering(co.id)
        order by s.submitted_at desc nulls last, a.title, sa.position
        limit 120
      `,
      tx.$queryRaw<{ id: string; title: string; description: string | null; kind: string }[]>`
        select m.id::text as id, m.title, m.description, m.kind::text as kind
        from public.materials m
        join public.course_offerings co on co.id=m.offering_id and co.tenant_id=m.tenant_id
        where co.course_id=${request.body.courseId}::uuid and co.tenant_id=private.tenant_id()
          and private.enrolled_in_offering(co.id) and m.is_published=true and (m.release_at is null or m.release_at<=now())
        order by m.created_at desc limit 50
      `,
    ]));

    const results = rawResults.map((row) => {
      const optionMap = row.question_content?.options && typeof row.question_content.options === "object" && !Array.isArray(row.question_content.options)
        ? row.question_content.options as Record<string, string> : {};
      const selected = Array.isArray(row.response) ? row.response.filter((value): value is string => typeof value === "string")
        : typeof row.response === "string" ? [row.response] : [];
      const responseText = ["mcq_single", "mcq_multi", "true_false"].includes(row.question_type)
        ? selected.map((id) => row.question_type === "true_false" ? (id === "true" ? "True" : id === "false" ? "False" : id)
          : optionMap[id] ?? id).filter(Boolean).join(", ")
        : row.response_text ?? (typeof row.response === "string" ? row.response : "");
      return { evidenceId: row.evidence_id, assessmentTitle: row.assessment_title, attemptNo: row.attempt_no,
        submittedAt: row.submitted_at?.toISOString() ?? null, question: row.question, questionType: row.question_type,
        responseText, score: row.score, maxScore: row.max_score, isCorrect: row.is_correct,
        feedback: row.feedback, explanation: row.explanation,
        rubricFeedback: Array.isArray(row.rubric_feedback) ? row.rubric_feedback : [] };
    });
    const safeMaterials = materials.map((material) => ({ id: material.id, title: material.title,
      description: material.description, kind: material.kind }));
    const redactForAI = (value: string | null | undefined, limit = 1800) => (value ?? "").slice(0, limit)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted email]")
      .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, "[redacted phone]")
      .replace(/\b\d{7,}\b/g, "[redacted number]");
    const limitations: string[] = [];
    if (rawResults.length === 120) limitations.push("Only the 120 most recent released question scores are included.");
    if (materials.length === 50) limitations.push("Only the 50 most recent published course materials are included for recommendations.");
    if (!results.length) limitations.push("Question-level feedback appears here only after your instructor releases scored answers.");

    let analysis: { summary: string; recurringWeaknesses: unknown[]; nextSteps: unknown[]; limitations: string[] } | null = null;
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (results.length && serviceUrl && internalKey && accessToken) {
      const evidence = results.slice(0, 40).map((item) => ({
        evidence_id: item.evidenceId, assessment_title: redactForAI(item.assessmentTitle, 240),
        question: redactForAI(item.question, 5000), question_type: item.questionType,
        response: redactForAI(item.responseText), score: item.score, max_score: item.maxScore, is_correct: item.isCorrect,
        feedback: redactForAI(item.feedback, 1500), explanation: redactForAI(item.explanation, 1500),
        rubric_feedback: (Array.isArray(item.rubricFeedback) ? item.rubricFeedback : []).map((entry) => {
          const rubric = entry as Record<string, unknown>;
          return { criterion: redactForAI(typeof rubric.criterion === "string" ? rubric.criterion : "", 160),
            points: Number(rubric.points) || 0, maxPoints: Number(rubric.maxPoints) || 1,
            feedback: redactForAI(typeof rubric.feedback === "string" ? rubric.feedback : "", 900) };
        }),
      }));
      const aiCourse = { id: courseRows[0].id, code: redactForAI(courseRows[0].code, 80),
        title: redactForAI(courseRows[0].title, 240), description: redactForAI(courseRows[0].description, 1200) };
      const aiMaterials = safeMaterials.slice(0, 40).map((item) => ({ id: item.id,
        title: redactForAI(item.title, 240), description: redactForAI(item.description, 1200), kind: item.kind }));
      const payload = { course: aiCourse, results: evidence, materials: aiMaterials, language: request.body.language };
      try {
        const upstream = await fetch(new URL("/v1/student/learning-feedback", serviceUrl), { method: "POST",
          headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
            "x-cohort-student-access-token": accessToken, "x-cohort-student-id": request.user.sub },
          body: JSON.stringify(payload), signal: AbortSignal.timeout(90_000) });
        if (upstream.ok) {
          const parsed = LearningFeedbackResponse.safeParse(await upstream.json());
          if (parsed.success) {
            const evidenceIds = new Set(evidence.map((item) => item.evidence_id));
            const materialIds = new Set(safeMaterials.slice(0, 40).map((item) => item.id));
            const valid = parsed.data.recurring_weaknesses.every((item) => item.evidence_ids.length >= 2
              && item.evidence_ids.every((id) => evidenceIds.has(id)) && item.material_ids.every((id) => materialIds.has(id)))
              && parsed.data.next_steps.every((item) => item.evidence_ids.length >= 1 && item.evidence_ids.every((id) => evidenceIds.has(id))
              && item.material_ids.every((id) => materialIds.has(id)));
            if (valid) analysis = { summary: parsed.data.summary,
              recurringWeaknesses: parsed.data.recurring_weaknesses.map((item) => ({ topic: item.topic,
                evidenceIds: item.evidence_ids, rationale: item.rationale, action: item.action, materialIds: item.material_ids })),
              nextSteps: parsed.data.next_steps.map((item) => ({ action: item.action, reason: item.reason, evidenceIds: item.evidence_ids, materialIds: item.material_ids })),
              limitations: parsed.data.limitations };
            else limitations.push("AI study guidance was withheld because it referenced evidence or materials outside this course.");
          } else limitations.push("AI study guidance returned an invalid structure; published question feedback is still available.");
        } else limitations.push("AI study guidance is temporarily unavailable; published question feedback is still available.");
      } catch { limitations.push("AI study guidance is temporarily unavailable; published question feedback is still available."); }
      if (results.length > evidence.length) limitations.push("AI recurring-pattern analysis uses only the 40 most recent question results.");
      if (safeMaterials.length > 40) limitations.push("AI recommendations consider only the 40 most recent published course materials.");
    } else if (results.length) {
      limitations.push("AI study guidance is not configured; released question-level scores and feedback are still available.");
    }

    return { course: courseRows[0], results, materials: safeMaterials, analysis,
      limitations: [...limitations, ...(analysis?.limitations ?? [])], truncated: rawResults.length === 120 };
  });

  api.post("/me/assessment-attempts/:id/submit", { schema: { params: IdParams } }, async (request) => {
    const rows = await request.withDb((tx) => tx.$queryRaw<{ id: string; status: string; submitted_at: Date | null; is_late: boolean }[]> `
      select s.id, s.status::text as status, s.submitted_at, s.is_late
      from public.submit_attempt(${request.params.id}::uuid) s
    `);
    if (!rows[0]) throw new ApiError(404, "not_found", "Assessment attempt not found.");
    return { id: rows[0].id, status: rows[0].status, submittedAt: rows[0].submitted_at?.toISOString() ?? null, isLate: rows[0].is_late };
  });
};

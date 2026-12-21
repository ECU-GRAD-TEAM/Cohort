import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const IdParams = z.object({ id: z.string().uuid() }).strict();
const AnswerParams = z.object({ id: z.string().uuid(), answerId: z.string().uuid() }).strict();
const AnswerInput = z.object({ responseText: z.string().max(10000) }).strict();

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
        id: string; question_id: string; position: number; response_text: string | null;
        stem: string; question_type: string; content: unknown; points: number;
        score_points: number | null; score_feedback: string | null; is_correct: boolean | null;
        explanation: string | null;
      }[]> `
        select sa.id, sa.question_id, sa.position, sa.response_text, q.stem,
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
        id: a.id, questionId: a.question_id, position: a.position, responseText: a.response_text,
        stem: a.stem, type: a.question_type, content: a.content, points: a.points,
        scorePoints: a.score_points, feedback: a.score_feedback, isCorrect: a.is_correct,
        explanation: a.explanation,
      })),
    };
  });

  api.patch("/me/assessment-attempts/:id/answers/:answerId", { schema: { params: AnswerParams, body: AnswerInput } }, async (request) => {
    const saved = await request.withDb((tx) => tx.$queryRaw<{ id: string }[]> `
      update public.submission_answers sa
      set response_text=${request.body.responseText},
          response=to_jsonb(${request.body.responseText}::text),
          saved_at=now()
      where sa.id=${request.params.answerId}::uuid
        and sa.submission_id=${request.params.id}::uuid
        and sa.tenant_id=private.tenant_id()
        and exists (
          select 1 from public.submissions s
          where s.id=sa.submission_id and s.tenant_id=sa.tenant_id
            and s.student_id=auth.uid() and s.status='in_progress'
        )
        and private.owns_open_submission(sa.submission_id)
      returning sa.id
    `);
    if (!saved[0]) throw new ApiError(409, "conflict", "This answer can no longer be saved. The attempt may have expired or been submitted.");
    return { saved: true, answerId: saved[0].id };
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

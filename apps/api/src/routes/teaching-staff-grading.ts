import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const Params = z.object({ id: z.string().uuid() }).strict();
const GradingSuggestion = z.object({
  total_points: z.number().finite().nonnegative(),
  confidence: z.number().finite().min(0).max(1),
  summary_feedback: z.string(),
  model: z.string(),
  flags: z.array(z.string()),
  answer_scores: z.array(z.object({
    position: z.number().int().nonnegative(),
    points: z.number().finite().nonnegative(),
    feedback: z.string(),
    flags: z.array(z.string()),
    criterion_scores: z.array(z.object({
      criterion_id: z.string(), title: z.string(), points: z.number().finite().nonnegative(),
      rationale: z.string(), quote: z.string(),
    })),
  })),
});

type Criterion = { id: string; title: string; description: string | null; max_points: number; levels: unknown[] };
type AnswerRow = {
  answer_id: string; tenant_id: string; offering_id: string; assessment_id: string; assessment_title: string;
  instructions: string | null; assessment_maximum: number; position: number; response_text: string | null;
  response_json: unknown; question_content: unknown; answer_key: unknown;
  question: string; question_type: string; maximum_points: number; rubric_criteria: Criterion[];
};
type ModelRow = { id: string; model_name: string };

export const teachingStaffGradingRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.post("/teaching-staff-ai/submissions/:id/grade-suggestion", { schema: { params: Params } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff AI service is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");

    const prepared = await request.withDb(async (tx) => {
      const account = await tx.$queryRaw<{ user_type: string; has_teaching_assignment: boolean }[]>`select
        u.user_type::text as user_type,
        exists (select 1 from public.section_instructors si where si.user_id=u.id and si.tenant_id=u.tenant_id) as has_teaching_assignment
        from public.users u where u.id=${request.user.sub}::uuid limit 1`;
      if (account[0]?.user_type !== "staff" || !account[0]?.has_teaching_assignment) {
        throw new ApiError(403, "forbidden", "Assigned teaching staff only.");
      }

      const answers = await tx.$queryRaw<AnswerRow[]>`select
        sa.id as answer_id, sa.tenant_id, s.offering_id, a.id as assessment_id,
        a.title as assessment_title, a.instructions,
        coalesce(a.max_score, (select sum(aq2.points) from public.assessment_questions aq2 where aq2.assessment_id=a.id))::float8 as assessment_maximum,
        sa.position, sa.response_text, sa.response as response_json, q.content as question_content, k.answer as answer_key,
        q.stem as question, q.type::text as question_type, aq.points::float8 as maximum_points,
        coalesce((select jsonb_agg(jsonb_build_object('id',rc.id::text,'title',rc.title,'description',rc.description,
          'max_points',rc.max_points,'levels',rc.levels) order by rc.position)
          from public.rubric_criteria rc where rc.rubric_id=coalesce(aq.rubric_id,a.rubric_id) and rc.tenant_id=sa.tenant_id), '[]'::jsonb) as rubric_criteria
        from public.submission_answers sa
        join public.submissions s on s.id=sa.submission_id and s.tenant_id=sa.tenant_id
        join public.assessments a on a.id=s.assessment_id and a.tenant_id=s.tenant_id
        join public.assessment_questions aq on aq.id=sa.assessment_question_id and aq.tenant_id=sa.tenant_id
        join public.questions q on q.id=sa.question_id and q.tenant_id=sa.tenant_id
        left join public.question_answer_keys k on k.question_id=q.id and k.tenant_id=q.tenant_id
        where s.id=${request.params.id}::uuid and s.status='submitted'
        order by sa.position`;
      if (!answers.length) throw new ApiError(404, "not_found", "Submitted attempt not found or not assigned to you.");
      const models = await tx.$queryRaw<ModelRow[]>`select id,model_name from public.model_versions
        where tenant_id=${answers[0]!.tenant_id}::uuid and provider='google' and purpose='grading' and status='active'
        order by created_at desc limit 1`;
      if (!models[0]) throw new ApiError(503, "internal", "No active Google grading model is configured for this university.");
      return { answers, model: models[0] };
    });

    const first = prepared.answers[0]!;
    const submission = {
      assessment: { title: first.assessment_title, instructions: first.instructions, maximum_score: Number(first.assessment_maximum) },
      answers: prepared.answers.map((answer) => {
        const content = answer.question_content && typeof answer.question_content === "object"
          ? answer.question_content as Record<string, unknown> : {};
        const optionMap = content.options && typeof content.options === "object" && !Array.isArray(content.options)
          ? content.options as Record<string, string> : {};
        const response = answer.response_json;
        const selectedIds = Array.isArray(response) ? response.filter((value): value is string => typeof value === "string")
          : typeof response === "string" ? [response] : [];
        const studentResponse = ["mcq_single", "mcq_multi", "true_false"].includes(answer.question_type)
          ? selectedIds.map((id) => optionMap[id] ?? id).filter(Boolean).join(", ")
          : answer.response_text ?? (typeof response === "string" ? response : "");
        return {
        position: Number(answer.position), question: answer.question, question_type: answer.question_type,
        question_content: content, answer_key: answer.answer_key ?? null,
        maximum_points: Number(answer.maximum_points), student_response: studentResponse,
        rubric_criteria: Array.isArray(answer.rubric_criteria) ? answer.rubric_criteria.map((criterion) => ({
          id: criterion.id, title: criterion.title, description: criterion.description,
          max_points: Number(criterion.max_points), levels: criterion.levels,
        })) : [],
      };}),
    };

    const gradingRequest = { ...submission, model: prepared.model.model_name };
    if (JSON.stringify(gradingRequest).length > 60_000) throw new ApiError(413, "invalid_request", "This assessment attempt is too large for one AI grading request.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/grade", serviceUrl), {
        method: "POST",
        headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-staff-access-token": accessToken, "x-cohort-staff-id": request.user.sub },
        body: JSON.stringify(gradingRequest),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      throw new ApiError(502, "internal", "The grading service is temporarily unavailable.");
    }
    if (!upstream.ok) throw new ApiError(502, "internal", "The grading service could not generate a valid suggestion.");
    const generated = GradingSuggestion.safeParse(await upstream.json());
    if (!generated.success) throw new ApiError(502, "internal", "The grading service returned an invalid suggestion.");
    const suggestion = generated.data;
    const maximumTotal = submission.answers.reduce((sum, answer) => sum + answer.maximum_points, 0);
    if (suggestion.answer_scores.length !== submission.answers.length || suggestion.total_points > maximumTotal ||
        suggestion.total_points > Number(first.assessment_maximum) ||
        Math.abs(suggestion.answer_scores.reduce((sum, score) => sum + score.points, 0) - suggestion.total_points) > 0.05) {
      throw new ApiError(502, "internal", "The grading suggestion failed total-score validation.");
    }

    for (const [index, score] of suggestion.answer_scores.entries()) {
      const answer = submission.answers[index]!;
      if (score.position !== answer.position || score.points > answer.maximum_points ||
          score.criterion_scores.length !== answer.rubric_criteria.length ||
          new Set(score.criterion_scores.map((criterion) => criterion.criterion_id)).size !== answer.rubric_criteria.length) {
        throw new ApiError(502, "internal", "A question score or rubric result is outside its permitted range.");
      }
      const criteria = new Map(answer.rubric_criteria.map((criterion) => [criterion.id, criterion]));
      let criterionTotal = 0;
      const validatedCriteria = [];
      for (const criterionScore of score.criterion_scores) {
        const criterion = criteria.get(criterionScore.criterion_id);
        const normalizedQuote = criterionScore.quote.replace(/\s+/g, " ").trim().toLocaleLowerCase();
        const normalizedAnswer = answer.student_response.replace(/\s+/g, " ").trim().toLocaleLowerCase();
        if (!criterion || criterionScore.points > criterion.max_points ||
            (normalizedQuote && !normalizedAnswer.includes(normalizedQuote))) {
          throw new ApiError(502, "internal", "A rubric score or evidence quote failed validation.");
        }
        criterionTotal += criterionScore.points;
        validatedCriteria.push({ ...criterionScore, title: criterion.title });
      }
      score.criterion_scores = validatedCriteria;
      if (score.criterion_scores.length && Math.abs(criterionTotal - score.points) > 0.05) {
        throw new ApiError(502, "internal", "A question total does not match its rubric criteria.");
      }
    }

    const suggestions = await request.withDb(async (tx) => {
      const created: { id: string; submission_answer_id: string; total_points: number }[] = [];
      for (const [index, score] of suggestion.answer_scores.entries()) {
        const answer = prepared.answers[index]!;
        const rows = await tx.$queryRaw<{ id: string; submission_answer_id: string; total_points: number }[]>`insert into public.ai_grade_suggestions
          (tenant_id,submission_answer_id,offering_id,model_version_id,criterion_scores,total_points,confidence,passes,flags,status)
          values (${answer.tenant_id}::uuid,${answer.answer_id}::uuid,${answer.offering_id}::uuid,${prepared.model.id}::uuid,
            ${JSON.stringify(score.criterion_scores)}::jsonb,${score.points},${suggestion.confidence},1,
            ${JSON.stringify([...suggestion.flags, ...score.flags])}::jsonb,'pending_review')
          returning id,submission_answer_id,total_points::float8 as total_points`;
        if (!rows[0]) throw new ApiError(500, "internal", "The grading suggestion could not be saved.");
        created.push(rows[0]);
      }
      return created;
    });

    return {
      ...suggestion,
      answer_scores: suggestion.answer_scores.map((score, index) => ({ ...score, suggestion_id: suggestions[index]!.id })),
      suggestions,
    };
  });
  const SuggestionParams = z.object({ id: z.string().uuid() }).strict();
  const SuggestionDecision = z.object({ status: z.enum(["accepted", "rejected"]) }).strict();

  // Acceptance records a teacher-approved answer score. It never publishes a grade.
  api.patch("/teaching-staff-ai/grade-suggestions/:id", {
    schema: { params: SuggestionParams, body: SuggestionDecision },
  }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{
      id: string; tenant_id: string; submission_answer_id: string; offering_id: string;
      total_points: number; criterion_scores: unknown; maximum_points: number;
      submission_status: string; rubric_id: string | null;
    }[]>`
      select gs.id, gs.tenant_id, gs.submission_answer_id, gs.offering_id,
        gs.total_points::float8 as total_points, gs.criterion_scores,
        aq.points::float8 as maximum_points, sub.status::text as submission_status,
        coalesce(aq.rubric_id, a.rubric_id)::text as rubric_id
      from public.ai_grade_suggestions gs
      join public.submission_answers sa on sa.id=gs.submission_answer_id and sa.tenant_id=gs.tenant_id
      join public.submissions sub on sub.id=sa.submission_id and sub.tenant_id=sa.tenant_id
      join public.assessments a on a.id=sub.assessment_id and a.tenant_id=sub.tenant_id
      join public.assessment_questions aq on aq.id=sa.assessment_question_id and aq.tenant_id=sa.tenant_id
      where gs.id=\${request.params.id}::uuid
        and gs.status='pending_review'
        and gs.tenant_id=private.tenant_id()
        and private.teaches_offering(gs.offering_id)
      for update of gs
    `;
    const suggestion = rows[0];
    if (!suggestion) throw new ApiError(404, "not_found", "A pending grading suggestion was not found in your assigned sections.");

    if (request.body.status === "rejected") {
      const rejected = await tx.$queryRaw<{ id: string }[]>`
        update public.ai_grade_suggestions
        set status='rejected', reviewed_by=\${request.user.sub}::uuid, reviewed_at=now()
        where id=\${suggestion.id}::uuid and status='pending_review'
        returning id
      `;
      if (!rejected[0]) throw new ApiError(409, "conflict", "This suggestion was already reviewed.");
      return { id: suggestion.id, status: "rejected", scoreApplied: false, published: false };
    }

    if (suggestion.submission_status !== "submitted" ||
        !Number.isFinite(suggestion.maximum_points) || suggestion.total_points > suggestion.maximum_points) {
      throw new ApiError(409, "conflict", "The submission is no longer eligible for this suggested score.");
    }

    const existingScore = await tx.$queryRaw<{ submission_answer_id: string }[]>`
      select submission_answer_id from public.answer_scores
      where submission_answer_id=\${suggestion.submission_answer_id}::uuid
        and tenant_id=\${suggestion.tenant_id}::uuid
      for update
    `;
    if (existingScore.length) {
      throw new ApiError(409, "conflict", "A teacher score already exists for this answer. Keep the existing score or use the manual grading workflow.");
    }

    const rawCriteria = Array.isArray(suggestion.criterion_scores)
      ? suggestion.criterion_scores as Array<{ criterion_id?: unknown; points?: unknown; rationale?: unknown; quote?: unknown }>
      : [];
    const criteria = rawCriteria.map((item) => ({
      id: typeof item.criterion_id === "string" ? item.criterion_id : "",
      points: typeof item.points === "number" ? item.points : Number.NaN,
      rationale: typeof item.rationale === "string" ? item.rationale : "",
      quote: typeof item.quote === "string" ? item.quote : "",
    }));
    if (criteria.some((item) => !/^[0-9a-f-]{36}$/i.test(item.id) || !Number.isFinite(item.points) || item.points < 0)) {
      throw new ApiError(409, "conflict", "The saved rubric evidence is invalid and cannot be accepted.");
    }

    if (suggestion.rubric_id) {
      const allowed = await tx.$queryRaw<{ id: string; max_points: number }[]>`
        select id::text as id, max_points::float8 as max_points
        from public.rubric_criteria
        where rubric_id=\${suggestion.rubric_id}::uuid and tenant_id=\${suggestion.tenant_id}::uuid
      `;
      const byId = new Map(allowed.map((item) => [item.id, item.max_points]));
      if (criteria.length !== allowed.length ||
          criteria.some((item) => !byId.has(item.id) || item.points > byId.get(item.id)!) ||
          Math.abs(criteria.reduce((sum, item) => sum + item.points, 0) - suggestion.total_points) > 0.05) {
        throw new ApiError(409, "conflict", "The saved rubric scores no longer match the assessment rubric.");
      }
    } else if (criteria.length) {
      throw new ApiError(409, "conflict", "The suggestion contains rubric scores for an answer without a rubric.");
    }

    const feedback = criteria.map((item) =>
      (item.rationale + (item.quote ? \` Evidence: "\${item.quote}"\` : "")).trim()
    ).filter(Boolean).join("\\n");
    await tx.$executeRaw`
      insert into public.answer_scores
        (submission_answer_id,tenant_id,points,is_correct,source,feedback,scored_by)
      values (\${suggestion.submission_answer_id}::uuid,\${suggestion.tenant_id}::uuid,
        \${suggestion.total_points},null,'ai_accepted',nullif(\${feedback},''),\${request.user.sub}::uuid)
    `;
    for (const item of criteria) {
      await tx.$executeRaw`
        insert into public.rubric_scores
          (tenant_id,submission_answer_id,criterion_id,points,comment,source,scored_by)
        values (\${suggestion.tenant_id}::uuid,\${suggestion.submission_answer_id}::uuid,
          \${item.id}::uuid,\${item.points},nullif(\${item.rationale},''),'ai_accepted',\${request.user.sub}::uuid)
      `;
    }
    const accepted = await tx.$queryRaw<{ id: string }[]>`
      update public.ai_grade_suggestions
      set status='accepted', reviewed_by=\${request.user.sub}::uuid, reviewed_at=now()
      where id=\${suggestion.id}::uuid and status='pending_review'
      returning id
    `;
    if (!accepted[0]) throw new ApiError(409, "conflict", "This suggestion was already reviewed.");
    return { id: suggestion.id, status: "accepted", scoreApplied: true, published: false };
  }));

};

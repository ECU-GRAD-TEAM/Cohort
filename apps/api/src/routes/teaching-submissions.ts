import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const Params = z.object({ id: z.string().uuid() }).strict();
const DraftGrade = z.object({
  score: z.number().finite().nonnegative(),
  feedback: z.string().trim().max(5000).optional().default(""),
}).strict();

type SubmissionRow = {
  id: string; assessment_id: string; offering_id: string; student_id: string;
  attempt_no: number; status: "submitted" | "graded"; started_at: Date;
  submitted_at: Date | null; is_late: boolean; title: string; kind: string;
  max_score: number | null; instructions: string | null; student_name: string | null;
  grade_entry_id: string | null; grade_entry_status: 'draft' | 'published' | null;
  answers: unknown;
};

export const teachingSubmissionRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/teaching/submissions", async (request) => {
    const rows = await request.withDb((tx) => tx.$queryRaw<SubmissionRow[]>`
      select s.id, s.assessment_id, s.offering_id, s.student_id, s.attempt_no,
        s.status::text as status, s.started_at, s.submitted_at, s.is_late,
        a.title, a.kind::text as kind, coalesce(a.max_score, (select sum(aq.points) from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id))::float8 as max_score, a.instructions,
        pp.display_name as student_name, ge.id::text as grade_entry_id, ge.status::text as grade_entry_status,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', sa.id, 'question_id', sa.question_id, 'position', sa.position,
            'response', sa.response, 'response_text', sa.response_text,
            'question', q.stem, 'question_type', q.type::text, 'content', q.content,
            'points', aq.points::float8
          ) order by sa.position)
          from public.submission_answers sa
          join public.questions q on q.id=sa.question_id and q.tenant_id=sa.tenant_id
          join public.assessment_questions aq on aq.id=sa.assessment_question_id and aq.tenant_id=sa.tenant_id
          where sa.submission_id=s.id and sa.tenant_id=s.tenant_id
        ), '[]'::jsonb) as answers
      from public.submissions s
      join public.assessments a on a.id=s.assessment_id and a.tenant_id=s.tenant_id
      left join public.user_profiles pp on pp.user_id=s.student_id and pp.tenant_id=s.tenant_id
      left join lateral (
        select entry.id, entry.status from public.grade_entries entry
        where entry.tenant_id=s.tenant_id and entry.student_id=s.student_id
          and entry.offering_id=s.offering_id and entry.assessment_id=s.assessment_id
        order by entry.created_at desc limit 1
      ) ge on true
      where s.status in ('submitted','graded')
        and s.tenant_id=private.tenant_id()
        and private.teaches_offering(s.offering_id)
      order by s.submitted_at desc nulls last, s.started_at desc
      limit 150
    `);
    return { submissions: rows.map((row) => ({
      id: row.id, assessmentId: row.assessment_id, offeringId: row.offering_id,
      studentId: row.student_id, studentName: row.student_name, attemptNo: row.attempt_no,
      status: row.status, startedAt: row.started_at.toISOString(),
      gradeEntryId: row.grade_entry_id, gradeEntryStatus: row.grade_entry_status,
      submittedAt: row.submitted_at?.toISOString() ?? null, isLate: row.is_late,
      assessment: { title: row.title, kind: row.kind, maxScore: row.max_score, instructions: row.instructions },
      answers: row.answers,
    })) };
  });

  api.post("/teaching/submissions/:id/grade-draft", { schema: { params: Params, body: DraftGrade } }, async (request) => {
    const { score, feedback } = request.body;
    return request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{
        tenant_id: string; enrollment_id: string; student_id: string; offering_id: string;
        assessment_id: string; component_id: string | null; maximum: number;
      }[]>`
        select s.tenant_id, e.id as enrollment_id, s.student_id, s.offering_id, s.assessment_id,
          a.component_id, coalesce(a.max_score,
            (select sum(aq.points) from public.assessment_questions aq where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id)
          )::float8 as maximum
        from public.submissions s
        join public.assessments a on a.id=s.assessment_id and a.tenant_id=s.tenant_id
        join public.enrollments e on e.student_id=s.student_id and e.offering_id=s.offering_id
          and e.tenant_id=s.tenant_id and e.status='enrolled'
        where s.id=${request.params.id}::uuid and s.status='submitted'
          and s.tenant_id=private.tenant_id() and private.teaches_offering(s.offering_id)
        for update of s
      `;
      const attempt = rows[0];
      if (!attempt) throw new ApiError(404, "not_found", "Submitted attempt not found or not assigned to you.");
      if (!Number.isFinite(attempt.maximum) || attempt.maximum <= 0 || score > attempt.maximum) {
        throw new ApiError(400, "invalid_request", "The score must be within the assessment maximum.");
      }
      const published = await tx.$queryRaw<{ id: string }[]>`
        select id from public.grade_entries
        where tenant_id=${attempt.tenant_id}::uuid and assessment_id=${attempt.assessment_id}::uuid
          and student_id=${attempt.student_id}::uuid and status='published' limit 1
      `;
      if (published.length) throw new ApiError(409, "conflict", "A published grade already exists. Use the formal grade correction process.");
      const inserted = await tx.$queryRaw<{ id: string }[]>`
        insert into public.grade_entries
          (tenant_id,enrollment_id,student_id,offering_id,assessment_id,component_id,score,max_score,status,source,feedback)
        values (${attempt.tenant_id}::uuid,${attempt.enrollment_id}::uuid,${attempt.student_id}::uuid,
          ${attempt.offering_id}::uuid,${attempt.assessment_id}::uuid,${attempt.component_id}::uuid,
          ${score},${attempt.maximum},'draft','manual',nullif(${feedback},''))
        returning id
      `;
      if (!inserted[0]) throw new ApiError(500, "internal", "The draft grade could not be saved.");
      const updated = await tx.$queryRaw<{ id: string }[]>`
        update public.submissions set status='graded'
        where id=${request.params.id}::uuid and tenant_id=${attempt.tenant_id}::uuid and status='submitted'
        returning id
      `;
      if (!updated[0]) throw new ApiError(409, "conflict", "The attempt was already graded by another action.");
      return { saved: true, gradeEntryId: inserted[0].id, status: "draft", published: false };
    });
  });

  api.patch("/teaching/grade-entries/:id/publish", { schema: { params: Params } }, async (request) =>
    request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; published_at: Date }[]>`
        update public.grade_entries
        set status='published'
        where id=\${request.params.id}::uuid
          and status='draft'
          and tenant_id=private.tenant_id()
          and private.teaches_offering(offering_id)
        returning id::text as id, published_at
      `;
      if (!rows[0]) {
        throw new ApiError(409, "conflict", "The draft grade was not found, is no longer a draft, or is outside your assigned teaching sections.");
      }
      return { published: true, gradeEntryId: rows[0].id, publishedAt: rows[0].published_at.toISOString() };
    })
  );

};

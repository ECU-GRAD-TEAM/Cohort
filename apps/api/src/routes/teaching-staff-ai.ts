import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  MAX_CONVERSATION_ATTACHMENTS,
  mergeConversationAttachments,
  StaffAttachmentBody,
} from "../ai-attachments.ts";
import { ApiError } from "../errors.ts";

const ChatBody = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().max(12_000).default(""),
  language: z.enum(["auto", "en", "ar"]).default("auto"),
  skillId: z.enum(["lesson-design", "assessment-design", "rubric-review", "feedback-coach", "teaching-insights"]).optional(),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(12_000),
  }).strict()).max(20).default([]),
  attachments: z.array(StaffAttachmentBody).max(MAX_CONVERSATION_ATTACHMENTS).default([]),
}).strict().refine((body) => body.message.length > 0 || body.attachments.length > 0, "A message or attachment is required.");

const StaffResponse = z.object({
  answer: z.string(),
  language: z.string(),
  provider: z.string(),
  model: z.string(),
  latency_ms: z.number(),
  sources: z.array(z.string()),
  limitations: z.array(z.string()),
});

export const teachingStaffAiRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/teaching-staff-ai/sections", async (request) => request.withDb(async (tx) => {
    const sections = await tx.$queryRaw<Array<{ section_id: string; section_code: string; offering_id: string;
      course_code: string; course_title: string; term_code: string | null }>>`
      select s.id::text as section_id,s.code as section_code,o.id::text as offering_id,
        c.code as course_code,c.title as course_title,t.code as term_code
      from public.section_instructors si
      join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
      join public.course_offerings o on o.id=s.offering_id and o.tenant_id=s.tenant_id
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      left join public.terms t on t.id=o.term_id and t.tenant_id=o.tenant_id
      where si.user_id=${request.user.sub}::uuid and si.tenant_id=(select private.tenant_id())
      order by c.code,s.code limit 200`;
    return { sections: sections.map((section) => ({ id: section.section_id, code: section.section_code,
      offeringId: section.offering_id, courseCode: section.course_code, courseTitle: section.course_title, term: section.term_code })) };
  }));

  api.post("/teaching-staff-ai/chat", { schema: { body: ChatBody } }, async (request) => {
    const serviceUrl = (process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL);
    const internalKey = (process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY);
    if (!serviceUrl || !internalKey) {
      throw new ApiError(503, "internal", "The teaching staff assistant is not configured.");
    }

    // Do not trust client-side role claims. Resolve the role inside the caller's RLS context.
    const account = await request.withDb(async (tx) =>
      tx.$queryRaw<{ user_type: string; has_teaching_assignment: boolean }[]> `select
        u.user_type::text as user_type,
        exists (
          select 1 from public.section_instructors si
          where si.user_id = u.id and si.tenant_id = u.tenant_id
        ) as has_teaching_assignment
        from public.users u where u.id = ${request.user.sub}::uuid limit 1`
    );
    if (account[0]?.user_type !== "staff" || !account[0]?.has_teaching_assignment) {
      throw new ApiError(403, "forbidden", "The teaching staff assistant is available to academic staff only.");
    }

    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/chat", serviceUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cohort-internal-key": internalKey,
          "x-cohort-staff-access-token": accessToken,
          "x-cohort-staff-id": request.user.sub,
        },
        body: JSON.stringify({
          message: request.body.message,
          language: request.body.language,
          history: request.body.history,
          context: [],
          memory: {},
          attachments: [],
          skillId: request.body.skillId,
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      throw new ApiError(502, "internal", "The teaching staff assistant is temporarily unavailable.");
    }
    if (!upstream.ok) {
      throw new ApiError(502, "internal", "The teaching staff assistant could not complete the request.");
    }
    const parsed = StaffResponse.safeParse(await upstream.json());
    if (!parsed.success) {
      throw new ApiError(502, "internal", "The teaching staff assistant returned an invalid response.");
    }
    return parsed.data;
  });
  api.post("/teaching-staff-ai/chat/stream", { schema: { body: ChatBody } }, async (request, reply) => {
    const serviceUrl = (process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL);
    const internalKey = (process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY);
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff assistant is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");

    const prepared = await request.withDb(async (tx) => {
      const account = await tx.$queryRaw<{ id: string; tenant_id: string; user_type: string; has_teaching_assignment: boolean }[]> `select
        u.id, u.tenant_id, u.user_type::text as user_type,
        exists (select 1 from public.section_instructors si
          where si.user_id = u.id and si.tenant_id = u.tenant_id) as has_teaching_assignment
        from public.users u where u.id = ${request.user.sub}::uuid limit 1`;
      if (account[0]?.user_type !== "staff" || !account[0]?.has_teaching_assignment) {
        throw new ApiError(403, "forbidden", "The teaching assistant is available to assigned academic staff only.");
      }
      const normalizedMessage = request.body.message || ("Please review the attached file(s): " + request.body.attachments.map((a) => a.name).join(", "));
      let conversationId = request.body.conversationId;
      if (conversationId) {
        const found = await tx.$queryRaw<{ id: string }[]> `select id from public.ai_conversations
          where id = ${conversationId}::uuid and user_id = ${request.user.sub}::uuid limit 1`;
        if (!found[0]) throw new ApiError(404, "not_found", "Conversation not found.");
      } else {
        const created = await tx.$queryRaw<{ id: string }[]> `insert into public.ai_conversations (tenant_id,user_id,title,language)
          select tenant_id,id,left(${normalizedMessage},80),${request.body.language}
          from public.users where id = ${request.user.sub}::uuid returning id`;
        if (!created[0]) throw new ApiError(403, "forbidden", "University account not found.");
        conversationId = created[0].id;
      }
      const prefix = request.user.sub + "/" + conversationId + "/";
      for (const attachment of request.body.attachments) {
        if (!attachment.storagePath.startsWith(prefix) || attachment.storagePath.includes("..")) {
          throw new ApiError(400, "invalid_request", "Attachment path is not valid for this conversation.");
        }
      }
      const history = await tx.$queryRaw<{ role: "user" | "assistant"; content: string }[]> `select role,content
        from public.ai_conversation_messages where conversation_id = ${conversationId}::uuid
        order by created_at desc,id desc limit 20`;
      const priorAttachmentRows = await tx.$queryRaw<{ role: "user" | "assistant"; attachments: unknown }[]> `select role,attachments
        from public.ai_conversation_messages where conversation_id = ${conversationId}::uuid
        and role = 'user' and attachments <> '[]'::jsonb
        order by created_at desc,id desc limit 50`;
      const attachments = mergeConversationAttachments(
        request.body.attachments,
        priorAttachmentRows.reverse(),
        { schema: StaffAttachmentBody },
      );
      await tx.$executeRaw `insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content,attachments)
        select tenant_id,${conversationId}::uuid,'user',${normalizedMessage},${JSON.stringify(request.body.attachments)}::jsonb
        from public.ai_conversations where id = ${conversationId}::uuid`;
      return { conversationId: conversationId!, history: history.reverse(), normalizedMessage, attachments };
    });

    const abort = new AbortController();
    reply.raw.on("close", () => abort.abort());
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/chat/stream", serviceUrl), {
        method: "POST",
        headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-staff-access-token": accessToken, "x-cohort-staff-id": request.user.sub },
        body: JSON.stringify({ message: prepared.normalizedMessage, language: request.body.language,
          history: prepared.history, context: [], memory: {}, attachments: prepared.attachments, skillId: request.body.skillId }),
        signal: abort.signal,
      });
    } catch {
      if (!abort.signal.aborted) throw new ApiError(502, "internal", "The teaching staff assistant is temporarily unavailable.");
      return reply;
    }
    if (!upstream.ok || !upstream.body) throw new ApiError(502, "internal", "The teaching staff assistant could not start streaming.");
    const headers = Object.fromEntries(Object.entries(reply.getHeaders())
      .filter((entry): entry is [string, string | number | string[]] => entry[1] !== undefined));
    reply.hijack();
    reply.raw.writeHead(200, { ...headers, "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    reply.raw.write("data: " + JSON.stringify({ type: "conversation", conversationId: prepared.conversationId }) + "\n\n");
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let pending = "", answer = "", sources: string[] = [], limitations: string[] = [], failed = false;
    try {
      while (!abort.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const events = pending.split("\n\n");
        pending = events.pop() ?? "";
        for (const event of events) {
          const line = event.split("\n").find((item) => item.startsWith("data:"));
          if (!line) continue;
          let payload: { type: string; text?: string; message?: string; sources?: string[]; limitations?: string[] };
          try { payload = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (payload.type === "delta" && payload.text) answer += payload.text;
          if (payload.type === "done") { sources = payload.sources ?? []; limitations = payload.limitations ?? []; }
          if (payload.type === "error") failed = true;
          if (!reply.raw.write(event + "\n\n")) await new Promise<void>((resolve) => reply.raw.once("drain", resolve));
        }
      }
      if (!abort.signal.aborted && !failed && answer) {
        await request.withDb(async (tx) => {
          await tx.$executeRaw `insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content,sources,limitations)
            select tenant_id,${prepared.conversationId}::uuid,'assistant',${answer},${JSON.stringify(sources)}::jsonb,${JSON.stringify(limitations)}::jsonb
            from public.ai_conversations where id = ${prepared.conversationId}::uuid and user_id = ${request.user.sub}::uuid`;
          await tx.$executeRaw `update public.ai_conversations set updated_at = now()
            where id = ${prepared.conversationId}::uuid and user_id = ${request.user.sub}::uuid`;
        });
      }
    } finally {
      reader.releaseLock();
      if (!reply.raw.writableEnded) reply.raw.end();
    }
    return reply;
  });

  const PerformanceBody = z.object({ offeringId: z.string().uuid().optional(), language: z.enum(["en", "ar"]).default("en") }).strict();
  const PerformanceResponse = z.object({
    summary: z.string().min(5).max(1600),
    topic_insights: z.array(z.object({
      topic: z.string().min(2).max(160), assessment_ids: z.array(z.string()).min(1).max(40),
      learning_gap: z.string().min(5).max(1200), recommendation: z.string().min(5).max(1200),
      priority: z.enum(["high", "medium", "low"]),
    }).strict()).max(12),
    limitations: z.array(z.string()).max(8),
  }).strict();

  api.post("/teaching-staff-ai/performance-analysis", { schema: { body: PerformanceBody } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff AI service is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");

    const prepared = await request.withDb(async (tx) => {
      const account = await tx.$queryRaw<{ tenant_id: string; user_type: string; has_teaching_assignment: boolean }[]>`select
        u.tenant_id, u.user_type::text as user_type,
        exists (select 1 from public.section_instructors si where si.user_id=u.id and si.tenant_id=u.tenant_id) as has_teaching_assignment
        from public.users u where u.id=${request.user.sub}::uuid limit 1`;
      if (account[0]?.user_type !== "staff" || !account[0]?.has_teaching_assignment) {
        throw new ApiError(403, "forbidden", "Assigned teaching staff only.");
      }
      const rows = await tx.$queryRaw<{
        assessment_id: string; offering_id: string; title: string; course_code: string; course_title: string;
        average_percentage: number; students_count: number; graded_submissions: number; questions: unknown;
      }[]>`select a.id::text as assessment_id, a.offering_id::text as offering_id, a.title, c.code as course_code, c.title as course_title,
        round(avg(ge.score / nullif(ge.max_score,0) * 100)::numeric,2)::float8 as average_percentage,
        count(distinct ge.student_id)::int as students_count, count(ge.id)::int as graded_submissions,
        coalesce((select jsonb_agg(jsonb_build_object('stem',left(q.stem,4000),'question_type',q.type::text,
          'difficulty',q.difficulty::text) order by aq.position)
          from public.assessment_questions aq join public.questions q
            on q.id=aq.question_id and q.tenant_id=aq.tenant_id
          where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id), '[]'::jsonb) as questions
        from public.assessments a
        join public.course_offerings co on co.id=a.offering_id and co.tenant_id=a.tenant_id
        join public.courses c on c.id=co.course_id and c.tenant_id=co.tenant_id
        join public.grade_entries ge on ge.offering_id=a.offering_id and ge.tenant_id=a.tenant_id
          and ge.assessment_id=a.id and ge.status='published' and ge.published_at is not null and ge.max_score>0
          and not exists (select 1 from public.grade_entries newer
            where newer.supersedes_id=ge.id and newer.status='published')
        where a.tenant_id=${account[0]!.tenant_id}::uuid
          and exists (select 1 from public.section_instructors si
            join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
            where si.user_id=${request.user.sub}::uuid and si.tenant_id=a.tenant_id
              and s.offering_id=a.offering_id and (a.section_id is null or a.section_id=s.id))
          and (${request.body.offeringId ?? null}::uuid is null or a.offering_id=${request.body.offeringId ?? null}::uuid)
        group by a.id,a.title,c.code,c.title
        order by avg(ge.score / nullif(ge.max_score,0) * 100) asc, count(ge.id) desc
        limit 40`;
      return rows;
    });

    if (!prepared.length) return {
      summary: "No published assessment results are available for the assigned course selection yet.",
      assessments: [], topic_insights: [],
      limitations: ["Only published grades are included. Draft, pending-review, and unpublished results are excluded."],
    };
    const assessments = prepared.map((item) => ({
      assessment_id: item.assessment_id, offering_id: item.offering_id, title: item.title, course_code: item.course_code,
      course_title: item.course_title, average_percentage: Number(item.average_percentage),
      students_count: Number(item.students_count), graded_submissions: Number(item.graded_submissions),
      questions: Array.isArray(item.questions) ? item.questions.slice(0, 80) : [],
    }));
    // The analysis service accepts only assessment-level aggregates; offering_id stays in the reply for the course filter.
    const gradingRequest = { assessments: assessments.map(({ offering_id: _offering, ...item }) => item), language: request.body.language };
    if (JSON.stringify(gradingRequest).length > 90_000) throw new ApiError(413, "invalid_request", "The selected assessment data is too large to analyze.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/performance-analysis", serviceUrl), {
        method: "POST", headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-staff-access-token": accessToken, "x-cohort-staff-id": request.user.sub },
        body: JSON.stringify(gradingRequest), signal: AbortSignal.timeout(90_000),
      });
    } catch { throw new ApiError(502, "internal", "The performance analysis service is temporarily unavailable."); }
    if (!upstream.ok) throw new ApiError(502, "internal", "The performance analysis service could not complete the request.");
    const parsed = PerformanceResponse.safeParse(await upstream.json());
    if (!parsed.success) throw new ApiError(502, "internal", "The performance analysis service returned an invalid response.");
    const byId = new Map(assessments.map((item) => [item.assessment_id, item]));
    const topicInsights = parsed.data.topic_insights.map((insight) => {
      const evidence = insight.assessment_ids.map((id) => byId.get(id));
      if (evidence.some((item) => !item)) throw new ApiError(502, "internal", "An insight referenced an assessment outside your assigned courses.");
      return { ...insight, evidence };
    });
    return {
      summary: parsed.data.summary, assessments, topic_insights: topicInsights,
      limitations: [...parsed.data.limitations,
        "Grades are available at assessment level only; topic associations are inferred from question content and are not per-topic scores.",
        "Only published grade entries are included. AI-generated teaching suggestions require instructor judgment.",
        "The 60% dashboard count is a triage indicator, not a statement of the university's official passing threshold.",
        "AI topic priorities are qualitative recommendations and are not calibrated performance probabilities."],
    };
  });


  const ModelAnswerParams = z.object({ id: z.string().uuid() }).strict();
  const ModelAnswerBody = z.object({ assessmentId: z.string().uuid(), language: z.enum(["en", "ar"]).default("en") }).strict();
  const ModelAnswerResponse = z.object({ answers: z.array(z.object({ question_id: z.string().uuid(), body: z.string().min(20).max(12000) }).strict()).min(1).max(80) }).strict();

  api.post("/teaching-staff-ai/model-answers/generate", { schema: { body: ModelAnswerBody } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff AI service is not configured.");
    const accessToken = request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7).trim() : undefined;
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    const prepared = await request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ tenant_id: string; offering_id: string; title: string; instructions: string | null; questions: unknown; model_name: string }[]>`select
        a.tenant_id::text as tenant_id, a.offering_id::text as offering_id, a.title, a.instructions,
        coalesce((select jsonb_agg(jsonb_build_object('question_id',q.id::text,'stem',q.stem,'type',q.type::text,
          'content',q.content,'points',aq.points::float8,'rubric',coalesce((select jsonb_agg(jsonb_build_object(
            'title',rc.title,'description',rc.description,'max_points',rc.max_points) order by rc.position)
            from public.rubric_criteria rc where rc.rubric_id=coalesce(aq.rubric_id,a.rubric_id) and rc.tenant_id=a.tenant_id),'[]'::jsonb)) order by aq.position)
          from public.assessment_questions aq join public.questions q on q.id=aq.question_id and q.tenant_id=aq.tenant_id
          where aq.assessment_id=a.id and aq.tenant_id=a.tenant_id), '[]'::jsonb) as questions,
        (select mv.model_name from public.model_versions mv where mv.tenant_id=a.tenant_id and mv.provider='google'
          and mv.purpose='grading' and mv.status='active' order by mv.created_at desc limit 1) as model_name
        from public.assessments a where a.id=${request.body.assessmentId}::uuid
          and exists (select 1 from public.section_instructors si join public.sections s
            on s.id=si.section_id and s.tenant_id=si.tenant_id
            where si.user_id=${request.user.sub}::uuid and si.tenant_id=a.tenant_id
              and s.offering_id=a.offering_id and (a.section_id is null or a.section_id=s.id)) limit 1`;
      if (!rows[0]) throw new ApiError(404, "not_found", "Assessment not found in your assigned teaching sections.");
      if (!rows[0].model_name) throw new ApiError(503, "internal", "No active Google grading model is configured for this university.");
      const questions = Array.isArray(rows[0].questions) ? rows[0].questions as { question_id: string; stem: string; type: string; content: unknown; points: number; rubric: unknown[] }[] : [];
      if (!questions.length) throw new ApiError(400, "invalid_request", "Add at least one question before generating model answers.");
      return { ...rows[0], questions };
    });
    const payload = { assessment_id: request.body.assessmentId, title: prepared.title, instructions: prepared.instructions,
      questions: prepared.questions, language: request.body.language, model: prepared.model_name };
    if (JSON.stringify(payload).length > 80_000) throw new ApiError(413, "invalid_request", "This assessment is too large for model-answer generation.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/model-answers", serviceUrl), { method: "POST",
        headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-staff-access-token": accessToken, "x-cohort-staff-id": request.user.sub },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(90_000) });
    } catch { throw new ApiError(502, "internal", "The model-answer service is temporarily unavailable."); }
    if (!upstream.ok) throw new ApiError(502, "internal", "The model-answer service could not generate drafts.");
    const parsed = ModelAnswerResponse.safeParse(await upstream.json());
    if (!parsed.success) throw new ApiError(502, "internal", "The model-answer service returned an invalid response.");
    const allowed = new Set(prepared.questions.map((item) => item.question_id));
    if (parsed.data.answers.length !== prepared.questions.length ||
      new Set(parsed.data.answers.map((item) => item.question_id)).size !== allowed.size ||
      parsed.data.answers.some((item) => !allowed.has(item.question_id))) {
      throw new ApiError(502, "internal", "Generated answers did not cover the assessment questions exactly.");
    }
    const saved = await request.withDb(async (tx) => {
      const result = [];
      for (const answer of parsed.data.answers) {
        const existing = await tx.$queryRaw<{ id: string }[]>`select id::text as id from public.model_answers
          where tenant_id=${prepared.tenant_id}::uuid and assessment_id=${request.body.assessmentId}::uuid
            and question_id=${answer.question_id}::uuid and origin in ('ai_generated','ai_edited') and approved_at is null
          order by created_at desc limit 1`;
        if (existing[0]) {
          const updated = await tx.$queryRaw<{ id: string }[]>`update public.model_answers set body=${answer.body}
            where id=${existing[0].id}::uuid and tenant_id=${prepared.tenant_id}::uuid and approved_at is null returning id::text as id`;
          if (!updated[0]) throw new ApiError(409, "conflict", "An answer draft changed while generation was running.");
          result.push({ id: updated[0].id, question_id: answer.question_id, body: answer.body });
        } else {
          const inserted = await tx.$queryRaw<{ id: string }[]>`insert into public.model_answers
            (tenant_id,assessment_id,question_id,body,origin,created_by)
            values (${prepared.tenant_id}::uuid,${request.body.assessmentId}::uuid,${answer.question_id}::uuid,${answer.body},'ai_generated',${request.user.sub}::uuid)
            returning id::text as id`;
          if (!inserted[0]) throw new ApiError(500, "internal", "A model-answer draft could not be saved.");
          result.push({ id: inserted[0].id, question_id: answer.question_id, body: answer.body });
        }
      }
      return result;
    });
    return { answers: saved };
  });

  const ModelAnswerEditBody = z.object({ body: z.string().trim().min(20).max(12000) }).strict();
  api.patch("/teaching-staff-ai/model-answers/:id", { schema: { params: ModelAnswerParams, body: ModelAnswerEditBody } }, async (request) => {
    const rows = await request.withDb(async (tx) => tx.$queryRaw<{ id: string; approved_at: Date | null }[]>`update public.model_answers ma
      set body=${request.body.body}, approved_by=null, approved_at=null
      where ma.id=${request.params.id}::uuid and ma.approved_at is null
        and exists (select 1 from public.assessments a where a.id=ma.assessment_id and a.tenant_id=ma.tenant_id
          and exists (select 1 from public.section_instructors si join public.sections s
            on s.id=si.section_id and s.tenant_id=si.tenant_id
            where si.user_id=${request.user.sub}::uuid and si.tenant_id=a.tenant_id and s.offering_id=a.offering_id
              and (a.section_id is null or a.section_id=s.id))) returning ma.id::text as id, ma.approved_at`);
    if (!rows[0]) throw new ApiError(404, "not_found", "An editable model-answer draft was not found in your assigned sections.");
    return { id: rows[0].id, approved: false };
  });


  const TeachingPreparationBody = z.object({
    sectionId: z.string().uuid(),
    topic: z.string().trim().min(3).max(240),
    durationMinutes: z.number().int().min(15).max(180).default(60),
    audience: z.string().trim().max(240).optional(),
    learningGoals: z.array(z.string().trim().min(3).max(300)).max(8).default([]),
    language: z.enum(["en", "ar"]).default("en"),
  }).strict();
  const TeachingPreparationResponse = z.object({
    session_title: z.string().min(3).max(240),
    objectives: z.array(z.string().min(3).max(500)).min(1).max(8),
    agenda: z.array(z.object({ minutes: z.number().int().min(1).max(180), activity: z.string().min(3).max(1000) }).strict()).min(2).max(10),
    activities: z.array(z.string().min(3).max(1000)).min(1).max(8),
    teaching_content: z.array(z.object({
      type: z.enum(["mini_lecture", "worked_example", "student_handout", "discussion_prompt"]),
      title: z.string().min(3).max(180), content: z.string().min(20).max(2400),
    }).strict()).max(6).default([]),
    understanding_checks: z.array(z.string().min(3).max(500)).min(1).max(8),
    preparation_notes: z.array(z.string().min(3).max(500)).max(8),
    limitations: z.array(z.string().min(3).max(500)).max(8),
  }).strict();

  api.post("/teaching-staff-ai/teaching-preparation", { schema: { body: TeachingPreparationBody } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff AI service is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    const prepared = await request.withDb(async (tx) => tx.$queryRaw<{
      course_code: string; course_title: string; course_description: string | null; materials: unknown;
    }[]>`select c.code as course_code, c.title as course_title, c.description as course_description,
      coalesce(jsonb_agg(jsonb_build_object('title',m.title,'description',m.description,'kind',m.kind::text))
        filter (where m.id is not null), '[]'::jsonb) as materials
      from public.course_offerings co
      join public.courses c on c.id=co.course_id and c.tenant_id=co.tenant_id
      join public.sections s on s.offering_id=co.id and s.tenant_id=co.tenant_id
      join public.section_instructors si on si.section_id=s.id and si.tenant_id=s.tenant_id
        and si.user_id=${request.user.sub}::uuid
      left join public.materials m on m.offering_id=co.id and m.tenant_id=co.tenant_id
        and m.is_published=true and (m.release_at is null or m.release_at<=now())
      where s.id=${request.body.sectionId}::uuid
      group by c.code,c.title,c.description limit 1`);
    if (!prepared[0]) throw new ApiError(404, "not_found", "Course offering not found in your assigned teaching sections.");
    const materials = Array.isArray(prepared[0].materials) ? prepared[0].materials.slice(0, 40) : [];
    const payload = { ...request.body, course: { code: prepared[0].course_code, title: prepared[0].course_title,
      description: prepared[0].course_description, published_materials: materials } };
    if (JSON.stringify(payload).length > 24_000) throw new ApiError(413, "invalid_request", "The selected course context is too large to prepare.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/teaching-preparation", serviceUrl), { method: "POST",
        headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-staff-access-token": accessToken, "x-cohort-staff-id": request.user.sub },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(90_000) });
    } catch { throw new ApiError(502, "internal", "The teaching preparation service is temporarily unavailable."); }
    if (!upstream.ok) throw new ApiError(502, "internal", "The teaching preparation service could not complete the request.");
    const parsed = TeachingPreparationResponse.safeParse(await upstream.json());
    if (!parsed.success) throw new ApiError(502, "internal", "The teaching preparation service returned an invalid response.");
    const draft = await request.withDb((tx) => tx.$queryRaw<{ id: string }[]>`
      insert into public.teaching_preparation_drafts(tenant_id,instructor_id,section_id,topic,duration_minutes,language,content,status)
      select (select private.tenant_id()),${request.user.sub}::uuid,s.id,${request.body.topic},${request.body.durationMinutes},
        ${request.body.language},${JSON.stringify(parsed.data)}::jsonb,'draft'
      from public.sections s join public.section_instructors si on si.section_id=s.id and si.tenant_id=s.tenant_id
      where s.id=${request.body.sectionId}::uuid and s.tenant_id=(select private.tenant_id())
        and si.user_id=${request.user.sub}::uuid returning id::text as id`);
    if (!draft[0]) throw new ApiError(409, "conflict", "Your teaching assignment changed before the preparation draft could be saved.");
    return { draftId: draft[0].id, ...parsed.data, course: { code: prepared[0].course_code, title: prepared[0].course_title },
      limitations: [...parsed.data.limitations.slice(0, 7), "This is an AI-generated preparation draft. Review it against the official syllabus and your teaching context before use."] };
  });

  const PreparationDraftParams = z.object({ id: z.string().uuid() }).strict();
  const PreparationDraftUpdateBody = z.object({ content: TeachingPreparationResponse.optional(), status: z.enum(["archived"]).optional() })
    .strict().refine((value) => Object.keys(value).length > 0, "Provide draft content or archive the draft.");

  api.get("/teaching-staff-ai/teaching-preparations", async (request) => request.withDb(async (tx) => {
    const drafts = await tx.$queryRaw<Array<{ id: string; section_id: string; section_code: string; course_code: string;
      course_title: string; topic: string; duration_minutes: number; language: string; content: unknown;
      status: string; created_at: Date; updated_at: Date }>>`
      select d.id::text as id,d.section_id::text as section_id,s.code as section_code,c.code as course_code,
        c.title as course_title,d.topic,d.duration_minutes,d.language,d.content,d.status,d.created_at,d.updated_at
      from public.teaching_preparation_drafts d
      join public.sections s on s.id=d.section_id and s.tenant_id=d.tenant_id
      join public.course_offerings o on o.id=s.offering_id and o.tenant_id=s.tenant_id
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      where d.tenant_id=(select private.tenant_id()) and d.instructor_id=${request.user.sub}::uuid
      order by d.updated_at desc limit 100`;
    return { drafts: drafts.map((draft) => ({ ...draft,
      created_at: draft.created_at.toISOString(), updated_at: draft.updated_at.toISOString(),
    })) };
  }));

  api.patch("/teaching-staff-ai/teaching-preparations/:id", { schema: { params: PreparationDraftParams, body: PreparationDraftUpdateBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      update public.teaching_preparation_drafts d set
        content=case when ${request.body.content !== undefined} then ${request.body.content ? JSON.stringify(request.body.content) : null}::jsonb else d.content end,
        status=case when ${request.body.status === 'archived'} then 'archived' else d.status end,
        updated_at=now()
      where d.id=${request.params.id}::uuid and d.tenant_id=(select private.tenant_id())
        and d.instructor_id=${request.user.sub}::uuid and d.status='draft'
        and exists (select 1 from public.section_instructors si where si.section_id=d.section_id
          and si.tenant_id=d.tenant_id and si.user_id=${request.user.sub}::uuid)
      returning d.id::text as id,d.status`;
    if (!rows[0]) throw new ApiError(404, "not_found", "Editable teaching preparation draft not found.");
    return rows[0];
  }));


  const FrequentQuestionsBody = z.object({ sectionId: z.string().uuid(), language: z.enum(["en", "ar"]).default("en") }).strict();
  const FrequentQuestionsResponse = z.object({
    summary: z.string().min(5).max(1200),
    clusters: z.array(z.object({ topic: z.string().min(2).max(160), summary: z.string().min(5).max(900),
      message_ids: z.array(z.string().uuid()).min(2).max(100), recommended_response: z.string().min(5).max(1200),
      teaching_follow_up: z.string().min(5).max(900) }).strict()).max(10),
    limitations: z.array(z.string().min(5).max(500)).max(8),
  }).strict();

  api.post("/teaching-staff-ai/frequent-questions", { schema: { body: FrequentQuestionsBody } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff AI service is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    const messages = await request.withDb(async (tx) => tx.$queryRaw<{
      id: string; body: string; created_at: Date; course_code: string; course_title: string;
    }[]>`select m.id::text as id,left(m.body,1600) as body,m.created_at,c.code as course_code,c.title as course_title
      from public.section_instructors si
      join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
      join public.channels ch on ch.offering_id=s.offering_id and ch.tenant_id=s.tenant_id and ch.kind='course'
      join public.course_offerings co on co.id=s.offering_id and co.tenant_id=s.tenant_id
      join public.courses c on c.id=co.course_id and c.tenant_id=co.tenant_id
      join public.messages m on m.channel_id=ch.id and m.tenant_id=ch.tenant_id
      join public.users sender on sender.id=m.sender_id and sender.tenant_id=m.tenant_id
      where si.user_id=${request.user.sub}::uuid and si.tenant_id=private.tenant_id()
        and s.id=${request.body.sectionId}::uuid and ch.archived_at is null and sender.user_type::text='non_staff'
        and m.deleted_at is null and not m.is_hidden and m.created_at>=now()-interval '90 days'
        and (position('?' in m.body)>0 or position(chr(1567) in m.body)>0 or lower(m.body) ~ '(^|[^[:alnum:]])(how|what|why|when|where|can|does|is|are)([^[:alnum:]]|$)')
      order by m.created_at desc limit 250`);
    if (messages.length < 2) return { summary: "There are not enough recent question-like messages in this assigned course channel to identify recurring themes.",
      clusters: [], limitations: ["Only visible student-authored messages from this assigned course channel in the last 90 days are considered.",
        "Question detection uses question punctuation and common English question openings; unpunctuated Arabic questions may be missed."] };
    const safeMessages = messages.map((item) => ({ ...item, body: item.body
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]')
      .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[redacted phone]')
      .replace(/\b\d{7,}\b/g, '[redacted number]') }));
    const payload = { messages: safeMessages.map((item) => ({ id: item.id, text: item.body, course: item.course_code + " - " + item.course_title })), language: request.body.language };
    if (JSON.stringify(payload).length > 180_000) throw new ApiError(413, "invalid_request", "The recent question data is too large to analyze.");
    let upstream: globalThis.Response;
    try { upstream = await fetch(new URL("/v1/staff/frequent-questions", serviceUrl), { method: "POST",
      headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
        "x-cohort-staff-access-token": accessToken, "x-cohort-staff-id": request.user.sub },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(90_000) }); }
    catch { throw new ApiError(502, "internal", "The frequent-question analysis service is temporarily unavailable."); }
    if (!upstream.ok) throw new ApiError(502, "internal", "The frequent-question analysis service could not complete the request.");
    const parsed = FrequentQuestionsResponse.safeParse(await upstream.json());
    if (!parsed.success) throw new ApiError(502, "internal", "The frequent-question analysis service returned an invalid response.");
    const byId = new Map(safeMessages.map((item) => [item.id, item]));
    const clusters = parsed.data.clusters.map((cluster) => {
      const ids = [...new Set(cluster.message_ids)];
      if (ids.length < 2 || ids.some((id) => !byId.has(id))) throw new ApiError(502, "internal", "A question cluster referenced messages outside your assigned course channel.");
      const evidence = ids.map((id) => byId.get(id)!);
      return { topic: cluster.topic, summary: cluster.summary, question_count: ids.length,
        sample_questions: evidence.slice(0, 3).map((item) => item.body),
        course: { code: evidence[0]!.course_code, title: evidence[0]!.course_title },
        recommended_response: cluster.recommended_response, teaching_follow_up: cluster.teaching_follow_up };
    });
    return { summary: parsed.data.summary, clusters, limitations: [...parsed.data.limitations,
      "Counts reflect unique messages grouped by the model, not unique students or a statistically representative survey.",
      "Only recent visible questions in this assigned course channel are analyzed; direct messages and other channels are excluded."] };
  });

};

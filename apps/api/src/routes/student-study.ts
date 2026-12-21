import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const DeckBody = z.object({
  title: z.string().trim().min(1).max(120),
  sourceText: z.string().trim().min(300).max(15000),
  count: z.number().int().min(5).max(20).default(12),
  language: z.enum(["auto", "en", "ar"]).default("auto"),
}).strict();
const ReviewBody = z.object({ state: z.enum(["learning", "known"]) }).strict();
const GeneratedCards = z.object({
  cards: z.array(z.object({
    front: z.string().trim().min(1).max(1200),
    back: z.string().trim().min(1).max(2400),
  }).strict()).min(5).max(20),
}).strict();
const DeckId = z.object({ id: z.string().uuid() });
type DeckRow = {
  id: string; title: string; source_label: string; created_at: Date; updated_at: Date;
  card_count?: number; known_count?: number;
};
type CardRow = {
  id: string; front: string; back: string; position: number;
  review_state: "new" | "learning" | "known"; review_count: number; last_reviewed_at: Date | null;
};

export const studentStudyRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();


  const StudyNotesBody = z.object({
    task: z.enum(["summary", "explain"]),
    sourceText: z.string().trim().min(300).max(15000),
    question: z.string().trim().min(3).max(500).optional(),
    language: z.enum(["auto", "en", "ar"]).default("auto"),
  }).strict();

  const StudyNotesResult = z.object({
    summary: z.string().min(80).max(6000).nullable().optional(),
    key_points: z.array(z.string().min(1).max(1000)).max(12).default([]),
    terms: z.array(z.object({ term: z.string().min(1).max(200), definition: z.string().min(1).max(1000) }).strict()).max(15).default([]),
    explanation: z.string().min(80).max(5000).nullable().optional(),
    example: z.string().max(2500).nullable().optional(),
    quick_check: z.string().max(1200).nullable().optional(),
  }).strict();

  api.post("/student-ai/study-notes", { schema: { body: StudyNotesBody } }, async (request) => {
    const students = await request.withDb((tx) => tx.$queryRaw<{ id: string }[]>`select id from public.users where id=${request.user.sub}::uuid and user_type='non_staff' limit 1`);
    if (!students[0]) throw new ApiError(403, "forbidden", "A student university account is required.");
    if (request.body.task === "explain" && !request.body.question) {
      throw new ApiError(400, "invalid_request", "Enter a concept or question to explain.");
    }
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The study assistant is not configured.");
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/study/notes", serviceUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cohort-internal-key": internalKey,
          "x-cohort-student-access-token": accessToken,
          "x-cohort-student-id": request.user.sub,
        },
        body: JSON.stringify({
          task: request.body.task, source_text: request.body.sourceText,
          question: request.body.question, language: request.body.language,
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      throw new ApiError(502, "internal", "The study assistant is temporarily unavailable.");
    }
    if (!upstream.ok) throw new ApiError(502, "internal", "Study notes could not be generated. Please try again.");
    const parsed = StudyNotesResult.safeParse(await upstream.json().catch(() => null));
    if (!parsed.success) throw new ApiError(502, "internal", "The study assistant returned an invalid response.");
    if (request.body.task === "summary" && (!parsed.data.summary || parsed.data.key_points.length < 3 || parsed.data.explanation || parsed.data.example || parsed.data.quick_check)) {
      throw new ApiError(502, "internal", "The study assistant returned an incomplete summary.");
    }
    if (request.body.task === "explain" && (!parsed.data.explanation || !parsed.data.example || !parsed.data.quick_check || parsed.data.summary || parsed.data.key_points.length || parsed.data.terms.length)) {
      throw new ApiError(502, "internal", "The study assistant returned an incomplete explanation.");
    }
    return parsed.data;
  });

  api.get("/student-ai/flashcard-decks", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<DeckRow[]> `select d.id,d.title,d.source_label,d.created_at,d.updated_at,
      count(c.id)::int as card_count,
      count(c.id) filter (where c.review_state='known')::int as known_count
      from public.student_flashcard_decks d
      left join public.student_flashcards c on c.deck_id=d.id and c.tenant_id=d.tenant_id
      where d.student_id=${request.user.sub}::uuid
      group by d.id order by d.updated_at desc limit 100`;
  }));

  api.get("/student-ai/flashcard-decks/:id", { schema: { params: DeckId } }, async (request) =>
    request.withDb(async (tx) => {
      const decks = await tx.$queryRaw<DeckRow[]> `select id,title,source_label,created_at,updated_at
        from public.student_flashcard_decks where id=${request.params.id}::uuid
        and student_id=${request.user.sub}::uuid limit 1`;
      if (!decks[0]) throw new ApiError(404, "not_found", "Study deck not found.");
      const cards = await tx.$queryRaw<CardRow[]> `select id,front,back,position,review_state,review_count,last_reviewed_at
        from public.student_flashcards where deck_id=${request.params.id}::uuid
        order by position`;
      return { ...decks[0], cards };
    })
  );

  api.post("/student-ai/flashcard-decks", { schema: { body: DeckBody } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The study assistant is not configured.");
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/study/flashcards", serviceUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cohort-internal-key": internalKey,
          "x-cohort-student-access-token": accessToken,
          "x-cohort-student-id": request.user.sub,
        },
        body: JSON.stringify({
          title: request.body.title, source_text: request.body.sourceText,
          count: request.body.count, language: request.body.language,
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      throw new ApiError(502, "internal", "The study assistant is temporarily unavailable.");
    }
    if (!upstream.ok) throw new ApiError(502, "internal", "Flashcards could not be generated. Please try again.");
    const parsed = GeneratedCards.safeParse(await upstream.json().catch(() => null));
    if (!parsed.success || parsed.data.cards.length > request.body.count) {
      throw new ApiError(502, "internal", "The study assistant returned invalid flashcards.");
    }
    const normalized = parsed.data.cards.map((card) => card.front.toLocaleLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      throw new ApiError(502, "internal", "The study assistant returned duplicate flashcards.");
    }
    return request.withDb(async (tx) => {
      const decks = await tx.$queryRaw<DeckRow[]> `insert into public.student_flashcard_decks
        (tenant_id,student_id,title,source_label)
        select tenant_id,id,${request.body.title},'Student-provided notes'
        from public.users where id=${request.user.sub}::uuid and user_type='non_staff'
        returning id,title,source_label,created_at,updated_at`;
      if (!decks[0]) throw new ApiError(403, "forbidden", "University account not found.");
      const cards: CardRow[] = [];
      for (const [position, card] of parsed.data.cards.entries()) {
        const inserted = await tx.$queryRaw<CardRow[]> `insert into public.student_flashcards
          (tenant_id,deck_id,front,back,position)
          select tenant_id,id,${card.front},${card.back},${position}
          from public.student_flashcard_decks where id=${decks[0].id}::uuid
          and student_id=${request.user.sub}::uuid
          returning id,front,back,position,review_state,review_count,last_reviewed_at`;
        if (inserted[0]) cards.push(inserted[0]);
      }
      return { ...decks[0], cards };
    });
  });

  api.patch("/student-ai/flashcards/:id/review", { schema: { params: DeckId, body: ReviewBody } }, async (request) =>
    request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<CardRow[]> `update public.student_flashcards c
        set review_state=${request.body.state}, review_count=review_count+1, last_reviewed_at=now()
        where c.id=${request.params.id}::uuid and exists (
          select 1 from public.student_flashcard_decks d
          where d.id=c.deck_id and d.tenant_id=c.tenant_id and d.student_id=${request.user.sub}::uuid
        )
        returning id,front,back,position,review_state,review_count,last_reviewed_at`;
      if (!rows[0]) throw new ApiError(404, "not_found", "Flashcard not found.");
      return rows[0];
    })
  );

  api.delete("/student-ai/flashcard-decks/:id", { schema: { params: DeckId } }, async (request) =>
    request.withDb(async (tx) => {
      const deleted = await tx.$executeRaw `delete from public.student_flashcard_decks
        where id=${request.params.id}::uuid and student_id=${request.user.sub}::uuid`;
      if (!deleted) throw new ApiError(404, "not_found", "Study deck not found.");
      return { deleted: true };
    })
  );


const PracticeQuizBody = z.object({
  title: z.string().trim().min(1).max(160),
  sourceText: z.string().trim().min(300).max(15000),
  count: z.number().int().min(5).max(20).default(10),
  language: z.enum(["auto", "en", "ar"]).default("auto"),
}).strict();
const PracticeQuestion = z.object({
  id: z.string().min(1).max(20),
  question: z.string().min(5).max(1200),
  options: z.array(z.string().min(1).max(500)).length(4),
  correct_index: z.number().int().min(0).max(3),
  explanation: z.string().min(1).max(2000),
}).strict();
const GeneratedPracticeQuiz = z.object({ questions: z.array(PracticeQuestion.omit({ id: true })).min(5).max(20) }).strict();
const QuizParams = z.object({ id: z.string().uuid() });
const SubmitPracticeQuiz = z.object({
  answers: z.array(z.object({ question_id: z.string().min(1).max(20), selected_index: z.number().int().min(0).max(3) }).strict()).min(5).max(20),
}).strict();
type PracticeQuestionRow = { id: string; question: string; options: string[] };
type PracticeAnswerKeyRow = { id: string; correct_index: number; explanation: string };
type PracticeQuizRow = { id: string; title: string; source_label: string; questions: PracticeQuestionRow[]; created_at: Date };

  api.get("/student-ai/practice-quizzes", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<{id:string;title:string;question_count:number;attempt_count:number;best_score:number|null;created_at:Date}[]> `select q.id,q.title,jsonb_array_length(q.questions)::int as question_count,
      count(a.id)::int as attempt_count,max(a.score)::int as best_score,q.created_at
      from public.student_practice_quizzes q
      left join public.student_practice_quiz_attempts a on a.quiz_id=q.id and a.tenant_id=q.tenant_id
      where q.student_id=${request.user.sub}::uuid
      group by q.id order by q.created_at desc limit 100`;
  }));

  api.get("/student-ai/practice-quizzes/:id", { schema: { params: QuizParams } }, async (request) => request.withDb(async (tx) => {
    const quizzes = await tx.$queryRaw<PracticeQuizRow[]> `select id,title,source_label,questions,created_at
      from public.student_practice_quizzes where id=${request.params.id}::uuid
      and student_id=${request.user.sub}::uuid limit 1`;
    if (!quizzes[0]) throw new ApiError(404, "not_found", "Practice quiz not found.");
    const attempts = await tx.$queryRaw<{id:string;score:number;total_questions:number;completed_at:Date}[]> `select id,score,total_questions,completed_at
      from public.student_practice_quiz_attempts where quiz_id=${request.params.id}::uuid
      and student_id=${request.user.sub}::uuid order by completed_at desc limit 20`;
    return { ...quizzes[0], attempts };
  }));

  api.post("/student-ai/practice-quizzes", { schema: { body: PracticeQuizBody } }, async (request) => {
    const serviceUrl = process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY;
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The study assistant is not configured.");
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/study/practice-quiz", serviceUrl), {
        method: "POST", headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-student-access-token": accessToken, "x-cohort-student-id": request.user.sub },
        body: JSON.stringify({ title: request.body.title, source_text: request.body.sourceText, count: request.body.count, language: request.body.language }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch { throw new ApiError(502, "internal", "The study assistant is temporarily unavailable."); }
    if (!upstream.ok) throw new ApiError(502, "internal", "A practice quiz could not be generated. Please try again.");
    const parsed = GeneratedPracticeQuiz.safeParse(await upstream.json().catch(() => null));
    if (!parsed.success || parsed.data.questions.length > request.body.count) throw new ApiError(502, "internal", "The study assistant returned an invalid practice quiz.");
    const normalized = parsed.data.questions.map((item) => item.question.trim().toLocaleLowerCase());
    if (new Set(normalized).size !== normalized.length || parsed.data.questions.some((item) => new Set(item.options.map((option) => option.trim().toLocaleLowerCase())).size !== 4)) {
      throw new ApiError(502, "internal", "The study assistant returned duplicate quiz content.");
    }
    const questions = parsed.data.questions.map((item, index) => ({ ...item, id: `q${index + 1}` }));
    const answerKey: PracticeAnswerKeyRow[] = questions.map(({ id, correct_index, explanation }) => ({ id, correct_index, explanation }));
    const publicQuestions: PracticeQuestionRow[] = questions.map(({ id, question, options }) => ({ id, question, options }));
    return request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<PracticeQuizRow[]> `insert into public.student_practice_quizzes
        (tenant_id,student_id,title,source_label,questions)
        select tenant_id,id,${request.body.title},'Student-provided notes',${JSON.stringify(publicQuestions)}::jsonb
        from public.users where id=${request.user.sub}::uuid and user_type='non_staff'
        returning id,title,source_label,questions,created_at`;
      if (!rows[0]) throw new ApiError(403, "forbidden", "A student university account is required.");
      await tx.$executeRaw `insert into private.student_practice_quiz_keys (quiz_id,tenant_id,student_id,answer_key)
        select id,tenant_id,student_id,${JSON.stringify(answerKey)}::jsonb from public.student_practice_quizzes where id=${rows[0].id}::uuid`;
      return { ...rows[0], attempts: [] };
    });
  });

  api.post("/student-ai/practice-quizzes/:id/attempts", { schema: { params: QuizParams, body: SubmitPracticeQuiz } }, async (request) => request.withDb(async (tx) => {
    const quizzes = await tx.$queryRaw<PracticeQuizRow[]> `select id,title,source_label,questions,created_at
      from public.student_practice_quizzes where id=${request.params.id}::uuid
      and student_id=${request.user.sub}::uuid limit 1`;
    const quiz = quizzes[0];
    if (!quiz) throw new ApiError(404, "not_found", "Practice quiz not found.");
    if (request.body.answers.length !== quiz.questions.length || new Set(request.body.answers.map((item) => item.question_id)).size !== quiz.questions.length) {
      throw new ApiError(400, "invalid_request", "Submit exactly one answer for every question.");
    }
    const keys = await tx.$queryRaw<{answer_key:PracticeAnswerKeyRow[]}[]> `select answer_key from private.student_practice_quiz_keys
      where quiz_id=${request.params.id}::uuid and student_id=${request.user.sub}::uuid limit 1`;
    if (!keys[0]) throw new ApiError(404, "not_found", "Practice quiz answer key not found.");
    const keyById = new Map(keys[0].answer_key.map((item) => [item.id, item]));
    const submitted = new Map(request.body.answers.map((item) => [item.question_id, item.selected_index]));
    if (quiz.questions.some((item) => !submitted.has(item.id) || !keyById.has(item.id))) throw new ApiError(400, "invalid_request", "An answer is missing.");
    const graded = quiz.questions.map((item) => {
      const key = keyById.get(item.id)!;
      return { question_id: item.id, selected_index: submitted.get(item.id)!, correct_index: key.correct_index,
        correct: submitted.get(item.id) === key.correct_index, explanation: key.explanation };
    });
    const score = graded.filter((item) => item.correct).length;
    const inserted = await tx.$queryRaw<{id:string;score:number;total_questions:number;completed_at:Date}[]> `insert into public.student_practice_quiz_attempts
      (tenant_id,quiz_id,student_id,answers,score,total_questions)
      select tenant_id,id,${request.user.sub}::uuid,${JSON.stringify(graded)}::jsonb,${score},${quiz.questions.length}
      from public.student_practice_quizzes where id=${request.params.id}::uuid and student_id=${request.user.sub}::uuid
      returning id,score,total_questions,completed_at`;
    if (!inserted[0]) throw new ApiError(404, "not_found", "Practice quiz not found.");
    return { ...inserted[0], graded };
  }));

  api.delete("/student-ai/practice-quizzes/:id", { schema: { params: QuizParams } }, async (request) => request.withDb(async (tx) => {
    const deleted = await tx.$executeRaw `delete from public.student_practice_quizzes where id=${request.params.id}::uuid and student_id=${request.user.sub}::uuid`;
    if (!deleted) throw new ApiError(404, "not_found", "Practice quiz not found.");
    return { deleted: true };
  }));
};

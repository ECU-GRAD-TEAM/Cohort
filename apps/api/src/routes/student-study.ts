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
};

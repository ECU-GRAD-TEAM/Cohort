import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ChatBody = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(12_000),
  language: z.enum(["auto", "en", "ar"]).default("auto"),
}).strict();
const MemoryBody = z.object({
  enabled: z.boolean(),
  memory: z.record(z.string().max(64), z.union([z.string().max(500), z.boolean(), z.number(), z.array(z.string().max(100)).max(20)])).default({}),
}).strict().refine((value) => Object.keys(value.memory).length <= 20, "Memory may contain at most 20 items.");
const ResponseSchema = z.object({
  conversationId: z.string().uuid(),
  answer: z.string(), language: z.string(), provider: z.string(), model: z.string(),
  latency_ms: z.number(), sources: z.array(z.string()), limitations: z.array(z.string()),
});
const IdParams = z.object({ id: z.string().uuid() });
type ConversationRow = { id: string; title: string; language: string; created_at: Date; updated_at: Date };
type MessageRow = { id: string; role: "user" | "assistant"; content: string; sources: string[]; limitations: string[]; created_at: Date };

export const studentAiRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/student-ai/conversations", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<ConversationRow[]>`select id,title,language,created_at,updated_at
      from public.ai_conversations where user_id = ${request.user.sub}::uuid
      and archived_at is null order by updated_at desc limit 100`;
  }));

  api.get("/student-ai/conversations/:id", { schema: { params: IdParams } }, async (request) =>
    request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<ConversationRow[]>`select id,title,language,created_at,updated_at
        from public.ai_conversations where id = ${request.params.id}::uuid
        and user_id = ${request.user.sub}::uuid limit 1`;
      if (!rows[0]) throw new ApiError(404, "not_found", "Conversation not found.");
      const messages = await tx.$queryRaw<MessageRow[]>`select id,role,content,sources,limitations,created_at
        from public.ai_conversation_messages where conversation_id = ${request.params.id}::uuid
        order by created_at,id limit 500`;
      return { ...rows[0], messages };
    })
  );

  api.delete("/student-ai/conversations/:id", { schema: { params: IdParams } }, async (request) =>
    request.withDb(async (tx) => {
      const result = await tx.$executeRaw`delete from public.ai_conversations
        where id = ${request.params.id}::uuid and user_id = ${request.user.sub}::uuid`;
      if (result === 0) throw new ApiError(404, "not_found", "Conversation not found.");
      return { deleted: true };
    })
  );

  api.get("/student-ai/memory", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ enabled: boolean; memory: Record<string, unknown>; updated_at: Date }[]>`
      select enabled,memory,updated_at from public.ai_user_memory
      where user_id = ${request.user.sub}::uuid limit 1`;
    return rows[0] ?? { enabled: false, memory: {}, updated_at: null };
  }));

  api.put("/student-ai/memory", { schema: { body: MemoryBody } }, async (request) =>
    request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ enabled: boolean; memory: Record<string, unknown>; updated_at: Date }[]>`
        insert into public.ai_user_memory (tenant_id,user_id,enabled,memory)
        select tenant_id,id,${request.body.enabled},${JSON.stringify(request.body.memory)}::jsonb
        from public.users where id = ${request.user.sub}::uuid
        on conflict (tenant_id,user_id) do update
          set enabled = excluded.enabled, memory = excluded.memory, updated_at = now()
        returning enabled,memory,updated_at`;
      if (!rows[0]) throw new ApiError(403, "forbidden", "University account not found.");
      return rows[0];
    })
  );

  api.post("/student-ai/chat", { schema: { body: ChatBody, response: { 200: ResponseSchema } } }, async (request) => {
    const serviceUrl = process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The student assistant is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");

    const prepared = await request.withDb(async (tx) => {
      let conversationId = request.body.conversationId;
      if (conversationId) {
        const found = await tx.$queryRaw<{ id: string }[]>`select id from public.ai_conversations
          where id = ${conversationId}::uuid and user_id = ${request.user.sub}::uuid limit 1`;
        if (!found[0]) throw new ApiError(404, "not_found", "Conversation not found.");
      } else {
        const created = await tx.$queryRaw<{ id: string }[]>`insert into public.ai_conversations (tenant_id,user_id,title,language)
          select tenant_id,id,left(${request.body.message},80),${request.body.language}
          from public.users where id = ${request.user.sub}::uuid returning id`;
        if (!created[0]) throw new ApiError(403, "forbidden", "University account not found.");
        conversationId = created[0].id;
      }
      await tx.$executeRaw`insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content)
        select tenant_id,${conversationId}::uuid,'user',${request.body.message}
        from public.ai_conversations where id = ${conversationId}::uuid`;
      const history = await tx.$queryRaw<{ role: "user" | "assistant"; content: string }[]>`
        select role,content from public.ai_conversation_messages
        where conversation_id = ${conversationId}::uuid
        order by created_at desc,id desc limit 20`;
      const memory = await tx.$queryRaw<{ enabled: boolean; memory: Record<string, unknown> }[]>`
        select enabled,memory from public.ai_user_memory where user_id = ${request.user.sub}::uuid limit 1`;
      return { conversationId, history: history.reverse(), memory: memory[0]?.enabled ? memory[0].memory : {} };
    });

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/chat", serviceUrl), {
        method: "POST",
        headers: { "content-type": "application/json", "x-cohort-internal-key": internalKey,
          "x-cohort-student-access-token": accessToken, "x-cohort-student-id": request.user.sub },
        body: JSON.stringify({ message: request.body.message, history: prepared.history.slice(0,-1),
          language: request.body.language, context: [], memory: prepared.memory }),
        signal: AbortSignal.timeout(50_000),
      });
    } catch {
      throw new ApiError(502, "internal", "The student assistant is temporarily unavailable.");
    }
    if (!upstream.ok) {
      request.log.error({ upstreamStatus: upstream.status }, "Student AI service returned an unsuccessful response");
      throw new ApiError(upstream.status === 401 ? 503 : 502, "internal", "The student assistant could not complete the request.");
    }
    const data: unknown = await upstream.json();
    const parsed = ResponseSchema.omit({ conversationId: true }).safeParse(data);
    if (!parsed.success) throw new ApiError(502, "internal", "The student assistant returned an invalid response.");
    await request.withDb(async (tx) => {
      await tx.$executeRaw`insert into public.ai_conversation_messages
        (tenant_id,conversation_id,role,content,sources,limitations)
        select tenant_id,${prepared.conversationId}::uuid,'assistant',${parsed.data.answer},
          ${JSON.stringify(parsed.data.sources)}::jsonb,${JSON.stringify(parsed.data.limitations)}::jsonb
        from public.ai_conversations where id = ${prepared.conversationId}::uuid`;
      await tx.$executeRaw`update public.ai_conversations set updated_at=now()
        where id=${prepared.conversationId}::uuid and user_id=${request.user.sub}::uuid`;
    });
    return { ...parsed.data, conversationId: prepared.conversationId };
  });
};

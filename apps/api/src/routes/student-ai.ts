import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const AttachmentBody = z.object({
  id: z.string().uuid(),
  kind: z.enum(["image", "file", "voice"]),
  name: z.string().trim().min(1).max(255),
  mimeType: z.enum(["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/plain", "text/csv", "image/jpeg", "image/png", "image/webp", "image/gif", "audio/webm", "audio/ogg", "audio/mpeg", "audio/wav", "audio/mp4"]),
  size: z.number().int().positive().max(20 * 1024 * 1024),
  storagePath: z.string().min(1).max(512),
}).strict();
const ChatBody = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().max(12_000).default(""),
  language: z.enum(["auto", "en", "ar"]).default("auto"),
  attachments: z.array(AttachmentBody).max(5).default([]),
}).strict().refine((body) => body.message.length > 0 || body.attachments.length > 0, "A message or attachment is required.");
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
type MessageRow = { id: string; role: "user" | "assistant"; content: string; sources: string[]; limitations: string[]; attachments: unknown[]; created_at: Date };

export const studentAiRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.post("/student-ai/conversations", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<ConversationRow[]>`insert into public.ai_conversations (tenant_id,user_id,title,language)
      select tenant_id,id,'New conversation','auto' from public.users where id = ${request.user.sub}::uuid
      returning id,title,language,created_at,updated_at`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "University account not found.");
    return rows[0];
  }));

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
      const messages = await tx.$queryRaw<MessageRow[]>`select id,role,content,sources,limitations,attachments,created_at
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

    const normalizedMessage = request.body.message || (
      "Please review the attached file(s): " + request.body.attachments.map((attachment) => attachment.name).join(", ")
    );
    const prepared = await request.withDb(async (tx) => {
      let conversationId = request.body.conversationId;
      if (conversationId) {
        const found = await tx.$queryRaw<{ id: string }[]>`select id from public.ai_conversations
          where id = ${conversationId}::uuid and user_id = ${request.user.sub}::uuid limit 1`;
        if (!found[0]) throw new ApiError(404, "not_found", "Conversation not found.");
      } else {
        const created = await tx.$queryRaw<{ id: string }[]>`insert into public.ai_conversations (tenant_id,user_id,title,language)
          select tenant_id,id,left(${normalizedMessage},80),${request.body.language}
          from public.users where id = ${request.user.sub}::uuid returning id`;
        if (!created[0]) throw new ApiError(403, "forbidden", "University account not found.");
        conversationId = created[0].id;
      }
      const expectedPrefix = request.user.sub + "/" + conversationId + "/";
      for (const attachment of request.body.attachments) {
        if (!attachment.storagePath.startsWith(expectedPrefix) || attachment.storagePath.includes("..")) {
          throw new ApiError(400, "invalid_request", "Attachment path is not valid for this conversation.");
        }
      }
      const history = await tx.$queryRaw<{ role: "user" | "assistant"; content: string }[]>`
        select role,content from public.ai_conversation_messages
        where conversation_id = ${conversationId}::uuid
        order by created_at desc,id desc limit 20`;
      await tx.$executeRaw`insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content,attachments)
        select tenant_id,${conversationId}::uuid,'user',${normalizedMessage},${JSON.stringify(request.body.attachments)}::jsonb
        from public.ai_conversations where id = ${conversationId}::uuid`;
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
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
// What the assistant service answers with; the API adds the conversation it saved the turn in.
const UpstreamResponse = z.object({
  answer: z.string(), language: z.string(), provider: z.string(), model: z.string(),
  latency_ms: z.number(), sources: z.array(z.string()), limitations: z.array(z.string()),
});
const ResponseSchema = UpstreamResponse.extend({ conversationId: z.string().uuid() });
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


  type ChatInput = z.infer<typeof ChatBody>;
  async function prepareChat(request: FastifyRequest<{ Body: ChatInput }>) {
    const serviceUrl = (process.env.AI_SERVICE_URL ?? process.env.STUDENT_AI_SERVICE_URL);
    const internalKey = (process.env.AI_INTERNAL_KEY ?? process.env.STUDENT_AI_INTERNAL_KEY);
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The student assistant is not configured.");
    const accessToken = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    const normalizedMessage = request.body.message || ("Please review the attached file(s): " + request.body.attachments.map((a) => a.name).join(", "));
    const prepared = await request.withDb(async (tx) => {
      let conversationId = request.body.conversationId;
      if (conversationId) {
        const found = await tx.$queryRaw<{id:string}[]> `select id from public.ai_conversations where id=${conversationId}::uuid and user_id=${request.user.sub}::uuid limit 1`;
        if (!found[0]) throw new ApiError(404,"not_found","Conversation not found.");
      } else {
        const created = await tx.$queryRaw<{id:string}[]> `insert into public.ai_conversations (tenant_id,user_id,title,language)
          select tenant_id,id,left(${normalizedMessage},80),${request.body.language} from public.users where id=${request.user.sub}::uuid returning id`;
        if (!created[0]) throw new ApiError(403,"forbidden","University account not found.");
        conversationId = created[0].id;
      }
      const prefix = request.user.sub + "/" + conversationId + "/";
      for (const attachment of request.body.attachments) {
        if (!attachment.storagePath.startsWith(prefix) || attachment.storagePath.includes("..")) throw new ApiError(400,"invalid_request","Attachment path is not valid for this conversation.");
      }
      const history = await tx.$queryRaw<{role:"user"|"assistant";content:string}[]> `select role,content from public.ai_conversation_messages where conversation_id=${conversationId}::uuid order by created_at desc,id desc limit 20`;
      await tx.$executeRaw `insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content,attachments)
        select tenant_id,${conversationId}::uuid,'user',${normalizedMessage},${JSON.stringify(request.body.attachments)}::jsonb from public.ai_conversations where id=${conversationId}::uuid`;
      const memory = await tx.$queryRaw<{enabled:boolean;memory:Record<string,unknown>}[]> `select enabled,memory from public.ai_user_memory where user_id=${request.user.sub}::uuid limit 1`;
      return { conversationId: conversationId!, history: history.reverse(), memory: memory[0]?.enabled ? memory[0].memory : {} };
    });
    return { ...prepared, normalizedMessage, serviceUrl, internalKey, accessToken };
  }

  api.post("/student-ai/chat", { schema: { body: ChatBody, response: { 200: ResponseSchema } } }, async (request) => {
    const prepared = await prepareChat(request);
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/chat", prepared.serviceUrl), {
        method:"POST", headers:{"content-type":"application/json","x-cohort-internal-key":prepared.internalKey,
          "x-cohort-student-access-token":prepared.accessToken,"x-cohort-student-id":request.user.sub},
        body:JSON.stringify({message:prepared.normalizedMessage,history:prepared.history,language:request.body.language,memory:prepared.memory,context:[],attachments:request.body.attachments}),
        signal:AbortSignal.timeout(90_000),
      });
    } catch { throw new ApiError(502,"internal","The student assistant is temporarily unavailable."); }
    if (!upstream.ok) throw new ApiError(502,"internal","The student assistant could not complete the request.");
    const data: unknown = await upstream.json();
    const parsed = UpstreamResponse.safeParse(data);
    if (!parsed.success) throw new ApiError(502,"internal","The student assistant returned an invalid response.");
    const answer = parsed.data.answer;
    await request.withDb(async (tx) => {
      await tx.$executeRaw `insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content,sources,limitations)
        select tenant_id,${prepared.conversationId}::uuid,'assistant',${answer},${JSON.stringify(parsed.data.sources)}::jsonb,${JSON.stringify(parsed.data.limitations)}::jsonb
        from public.ai_conversations where id=${prepared.conversationId}::uuid`;
      await tx.$executeRaw `update public.ai_conversations set updated_at=now() where id=${prepared.conversationId}::uuid and user_id=${request.user.sub}::uuid`;
    });
    return { ...parsed.data, conversationId: prepared.conversationId };
  });

  api.post("/student-ai/chat/stream", { schema: { body: ChatBody } }, async (request, reply) => {
    const prepared = await prepareChat(request);
    const abort = new AbortController();
    reply.raw.on("close", () => abort.abort());
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/chat/stream", prepared.serviceUrl), {
        method:"POST", headers:{"content-type":"application/json","x-cohort-internal-key":prepared.internalKey,
          "x-cohort-student-access-token":prepared.accessToken,"x-cohort-student-id":request.user.sub},
        body:JSON.stringify({message:prepared.normalizedMessage,history:prepared.history,language:request.body.language,memory:prepared.memory,context:[],attachments:request.body.attachments}),
        signal:abort.signal,
      });
    } catch {
      if (!abort.signal.aborted) throw new ApiError(502,"internal","The student assistant is temporarily unavailable.");
      return reply;
    }
    if (!upstream.ok || !upstream.body) throw new ApiError(502,"internal","The student assistant could not start streaming.");
    // Taking over the raw response skips the headers hooks set on the reply (CORS), so carry them over.
    const hookHeaders = Object.fromEntries(
      Object.entries(reply.getHeaders()).filter((entry): entry is [string, string | number | string[]] => entry[1] !== undefined),
    );
    reply.hijack();
    reply.raw.writeHead(200,{...hookHeaders,"content-type":"text/event-stream; charset=utf-8","cache-control":"no-cache, no-transform","connection":"keep-alive","x-accel-buffering":"no"});
    // The browser needs the conversation's id to continue it, and only the API knows it.
    reply.raw.write("data: " + JSON.stringify({ type: "conversation", conversationId: prepared.conversationId }) + "\n\n");
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let pending = "", answer = "", metadata: {language:string;provider:string;model:string;latency_ms:number;sources:string[];limitations:string[]} | null = null;
    try {
      while (!abort.signal.aborted) {
        const {done,value} = await reader.read();
        if (done) break;
        pending += decoder.decode(value,{stream:true});
        const events = pending.split("\n\n");
        pending = events.pop() ?? "";
        for (const event of events) {
          const line = event.split("\n").find((item) => item.startsWith("data:"));
          if (!line) continue;
          let payload: {type:string;text?:string;message?:string;language?:string;provider?:string;model?:string;latency_ms?:number;sources?:string[];limitations?:string[]};
          try { payload = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (payload.type === "delta" && payload.text) answer += payload.text;
          if (payload.type === "done") metadata = {
            language:payload.language ?? request.body.language, provider:payload.provider ?? "gemini",
            model:payload.model ?? "unknown", latency_ms:payload.latency_ms ?? 0,
            sources:payload.sources ?? [], limitations:payload.limitations ?? [],
          };
          if (payload.type === "error") throw new Error(payload.message ?? "The assistant could not complete the request.");
          if (!reply.raw.write(event + "\n\n")) await new Promise<void>((resolve) => reply.raw.once("drain",resolve));
        }
      }
      if (!abort.signal.aborted && metadata && answer) {
        await request.withDb(async (tx) => {
          await tx.$executeRaw `insert into public.ai_conversation_messages (tenant_id,conversation_id,role,content,sources,limitations)
            select tenant_id,${prepared.conversationId}::uuid,'assistant',${answer},${JSON.stringify(metadata!.sources)}::jsonb,${JSON.stringify(metadata!.limitations)}::jsonb
            from public.ai_conversations where id=${prepared.conversationId}::uuid`;
          await tx.$executeRaw `update public.ai_conversations set updated_at=now() where id=${prepared.conversationId}::uuid and user_id=${request.user.sub}::uuid`;
        });
      }
    } catch (error) {
      if (!abort.signal.aborted) reply.raw.write("data: " + JSON.stringify({type:"error",message:error instanceof Error ? error.message : "Streaming failed."}) + "\n\n");
    } finally {
      reader.releaseLock();
      if (!reply.raw.writableEnded) reply.raw.end();
    }
    return reply;
  });
};

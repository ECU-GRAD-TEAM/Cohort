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
          history: prepared.history, context: [], memory: {}, attachments: prepared.attachments }),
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

};

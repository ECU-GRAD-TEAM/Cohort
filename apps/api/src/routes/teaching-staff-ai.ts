import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ChatBody = z.object({
  message: z.string().trim().min(1).max(12_000),
  language: z.enum(["auto", "en", "ar"]).default("auto"),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(12_000),
  }).strict()).max(20).default([]),
  attachments: z.array(z.object({
    id: z.string().uuid(),
    kind: z.enum(["file", "image", "voice"]),
    name: z.string().trim().min(1).max(255),
    mimeType: z.enum(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/csv"]),
    size: z.number().int().positive().max(20 * 1024 * 1024),
    storagePath: z.string().min(1).max(512),
  }).strict()).max(5).default([]),
}).strict();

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
    const serviceUrl = process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.STUDENT_AI_INTERNAL_KEY;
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

    const accessToken = /^Bearer\\s+(\\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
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
    const serviceUrl = process.env.STUDENT_AI_SERVICE_URL;
    const internalKey = process.env.STUDENT_AI_INTERNAL_KEY;
    if (!serviceUrl || !internalKey) throw new ApiError(503, "internal", "The teaching staff assistant is not configured.");
    const account = await request.withDb(async (tx) =>
      tx.$queryRaw<{ user_type: string; has_teaching_assignment: boolean }[]> `select
        u.user_type::text as user_type,
        exists (select 1 from public.section_instructors si
          where si.user_id = u.id and si.tenant_id = u.tenant_id) as has_teaching_assignment
        from public.users u where u.id = ${request.user.sub}::uuid limit 1`
    );
    if (account[0]?.user_type !== "staff" || !account[0]?.has_teaching_assignment) {
      throw new ApiError(403, "forbidden", "The teaching assistant is available to assigned academic staff only.");
    }
    const accessToken = /^Bearer\\s+(\\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (!accessToken) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    const abort = new AbortController();
    reply.raw.on("close", () => abort.abort());
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(new URL("/v1/staff/chat/stream", serviceUrl), {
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
          attachments: request.body.attachments,
        }),
        signal: abort.signal,
      });
    } catch {
      if (!abort.signal.aborted) throw new ApiError(502, "internal", "The teaching staff assistant is temporarily unavailable.");
      return reply;
    }
    if (!upstream.ok || !upstream.body) throw new ApiError(502, "internal", "The teaching staff assistant could not start streaming.");
    const headers = Object.fromEntries(
      Object.entries(reply.getHeaders()).filter((entry): entry is [string, string | number | string[]] => entry[1] !== undefined),
    );
    reply.hijack();
    reply.raw.writeHead(200, { ...headers, "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    try {
      while (!abort.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!reply.raw.write(decoder.decode(value, { stream: true }))) {
          await new Promise<void>((resolve) => reply.raw.once("drain", resolve));
        }
      }
    } finally {
      reader.releaseLock();
      if (!reply.raw.writableEnded) reply.raw.end();
    }
    return reply;
  });

};

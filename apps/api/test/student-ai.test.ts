import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, ownerQuery, seedUniversity, type University } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
let u: University;
let upstream: Server;
let upstreamUrl: string;
/** What the fake assistant service last received: path, headers and JSON body. */
let received: { path: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> } | null = null;

const reply = {
  answer: "Hello Sara.",
  language: "en",
  provider: "test",
  model: "fake",
  latency_ms: 5,
  sources: ["Student timetable"],
  limitations: [],
};

beforeAll(async () => {
  [t, u] = await Promise.all([createTestApp(), seedUniversity()]);
  // A stand-in for services/student-ai: answers /v1/chat with JSON and /v1/chat/stream with events.
  upstream = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      received = { path: req.url ?? "", headers: req.headers, body: JSON.parse(raw) };
      if (req.url === "/v1/chat") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(reply));
      } else {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ type: "delta", text: "Hello " })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: "delta", text: "again." })}\n\n`);
        res.end(`data: ${JSON.stringify({ type: "done", ...reply, answer: undefined })}\n\n`);
      }
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
});

afterEach(() => {
  vi.unstubAllEnvs();
  received = null;
});

afterAll(async () => {
  await new Promise((resolve) => upstream.close(resolve));
  await t.close();
  await closeOwnerPool();
});

const configure = () => {
  vi.stubEnv("STUDENT_AI_SERVICE_URL", upstreamUrl);
  vi.stubEnv("STUDENT_AI_INTERNAL_KEY", "test-internal-key");
};

const call = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, sub: string, payload?: object) =>
  t.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await t.tokenFor(sub)}` },
    ...(payload ? { payload } : {}),
  });

it("asks for a token", async () => {
  for (const url of ["/student-ai/conversations", "/student-ai/memory"]) {
    expect((await t.app.inject({ method: "GET", url })).statusCode).toBe(401);
  }
  expect((await t.app.inject({ method: "POST", url: "/student-ai/chat", payload: { message: "hi" } })).statusCode).toBe(401);
});

it("says the assistant is not configured when the service settings are missing", async () => {
  vi.stubEnv("STUDENT_AI_SERVICE_URL", "");
  const r = await call("POST", "/student-ai/chat", u.users.student, { message: "hi" });
  expect(r.statusCode).toBe(503);
});

it("refuses a chat body with fields it does not know, such as a client-side history", async () => {
  configure();
  const r = await call("POST", "/student-ai/chat", u.users.student, { message: "hi", history: [] });
  expect(r.statusCode).toBe(400);
});

it("starts a conversation, passes the student's identity to the service and saves both turns", async () => {
  configure();
  const r = await call("POST", "/student-ai/chat", u.users.student, { message: "What do I have on Sunday?" });
  expect(r.statusCode).toBe(200);
  const body = r.json();
  expect(body).toEqual({ ...reply, conversationId: expect.any(String) });

  expect(received?.path).toBe("/v1/chat");
  expect(received?.headers["x-cohort-internal-key"]).toBe("test-internal-key");
  expect(received?.headers["x-cohort-student-id"]).toBe(u.users.student);
  expect(received?.headers["x-cohort-student-access-token"]).toEqual(expect.any(String));
  expect(received?.body).toMatchObject({ message: "What do I have on Sunday?", history: [] });

  const conversation = await call("GET", `/student-ai/conversations/${body.conversationId}`, u.users.student);
  expect(conversation.statusCode).toBe(200);
  expect(conversation.json().messages.map((m: { role: string; content: string }) => [m.role, m.content])).toEqual([
    ["user", "What do I have on Sunday?"],
    ["assistant", "Hello Sara."],
  ]);

  // The next turn in the same conversation sends the earlier turns as history.
  const next = await call("POST", "/student-ai/chat", u.users.student, {
    conversationId: body.conversationId,
    message: "And Monday?",
  });
  expect(next.statusCode).toBe(200);
  expect(next.json().conversationId).toBe(body.conversationId);
  expect(received?.body.history).toEqual([
    { role: "user", content: "What do I have on Sunday?" },
    { role: "assistant", content: "Hello Sara." },
  ]);
});

it("streams an answer through and saves it once the stream is done", async () => {
  configure();
  const r = await t.app.inject({
    method: "POST",
    url: "/student-ai/chat/stream",
    headers: { authorization: `Bearer ${await t.tokenFor(u.users.student)}`, origin: "http://localhost:5173" },
    payload: { message: "Stream please" },
  });
  expect(r.statusCode).toBe(200);
  expect(r.headers["content-type"]).toContain("text/event-stream");
  expect(r.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  expect(r.body).toContain('"type":"delta"');
  // The first event names the conversation, so the next turn can continue it.
  const first = JSON.parse(r.body.split("\n\n")[0]!.replace(/^data: /, ""));
  expect(first).toEqual({ type: "conversation", conversationId: expect.any(String) });
  expect(received?.path).toBe("/v1/chat/stream");

  const [saved] = await ownerQuery<{ content: string }>(
    `select m.content from public.ai_conversation_messages m
     join public.ai_conversations c on c.id = m.conversation_id
     where c.user_id = $1 and m.role = 'assistant' and m.content = 'Hello again.'`,
    [u.users.student],
  );
  expect(saved?.content).toBe("Hello again.");
});

it("refuses an attachment stored outside the student's folder for the conversation", async () => {
  configure();
  const created = await call("POST", "/student-ai/conversations", u.users.student);
  expect(created.statusCode).toBe(200);
  const conversationId = created.json().id;
  const r = await call("POST", "/student-ai/chat", u.users.student, {
    conversationId,
    message: "",
    attachments: [{
      id: crypto.randomUUID(),
      kind: "file",
      name: "notes.pdf",
      mimeType: "application/pdf",
      size: 1000,
      storagePath: `${u.users.classmate}/${conversationId}/notes.pdf`,
    }],
  });
  expect(r.statusCode).toBe(400);
  expect(received).toBeNull();
});

it("keeps each student's conversations and memory to themselves", async () => {
  configure();
  const mine = (await call("POST", "/student-ai/chat", u.users.student, { message: "Private question" })).json();

  const listed = await call("GET", "/student-ai/conversations", u.users.classmate);
  expect(listed.json().map((c: { id: string }) => c.id)).not.toContain(mine.conversationId);
  expect((await call("GET", `/student-ai/conversations/${mine.conversationId}`, u.users.classmate)).statusCode).toBe(404);
  expect((await call("DELETE", `/student-ai/conversations/${mine.conversationId}`, u.users.classmate)).statusCode).toBe(404);
  const intrude = await call("POST", "/student-ai/chat", u.users.classmate, {
    conversationId: mine.conversationId,
    message: "Let me in",
  });
  expect(intrude.statusCode).toBe(404);

  expect((await call("GET", "/student-ai/memory", u.users.classmate)).json()).toMatchObject({ enabled: false, memory: {} });
  const saved = await call("PUT", "/student-ai/memory", u.users.student, { enabled: true, memory: { preferredName: "Sara" } });
  expect(saved.statusCode).toBe(200);
  expect((await call("GET", "/student-ai/memory", u.users.student)).json()).toMatchObject({
    enabled: true,
    memory: { preferredName: "Sara" },
  });
  expect((await call("GET", "/student-ai/memory", u.users.classmate)).json()).toMatchObject({ enabled: false });

  expect((await call("DELETE", `/student-ai/conversations/${mine.conversationId}`, u.users.student)).statusCode).toBe(200);
  expect((await call("GET", `/student-ai/conversations/${mine.conversationId}`, u.users.student)).statusCode).toBe(404);
});

it("requires authentication to generate study notes", async () => {
  const response = await t.app.inject({
    method: "POST",
    url: "/student-ai/study-notes",
    payload: { task: "summary", sourceText: "x".repeat(300) },
  });
  expect(response.statusCode).toBe(401);
});

it("validates study-aid task and source text", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST",
    url: "/student-ai/study-notes",
    headers: { authorization: `Bearer ${token}` },
    payload: { task: "quiz", sourceText: "too short" },
  });
  expect(response.statusCode).toBe(400);
});

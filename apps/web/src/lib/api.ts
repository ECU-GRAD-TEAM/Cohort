import {
  ApiErrorBody,
  EnrollmentsResponse,
  GradesResponse,
  MeResponse,
  SectionsResponse,
  StudentGpaResponse,
  TermsResponse,
  type ApiErrorCode,
} from "@cohort/contracts";

type StudentAiChatResponse = { conversationId: string; answer: string; language: string; provider: string; model: string; latency_ms: number; sources: string[]; limitations: string[] };
type AiConversationSummary = { id: string; title: string; language: string; created_at: string; updated_at: string };
type AiAttachment = { id: string; kind: "image" | "file" | "voice"; name: string; mimeType: string; size: number; storagePath: string };
type AiConversationDetail = AiConversationSummary & { messages: { id: string; role: "user" | "assistant"; content: string; sources: string[]; limitations: string[]; attachments: AiAttachment[]; created_at: string }[] };
type AiMemory = { enabled: boolean; memory: Record<string, unknown>; updated_at: string | null };
const objectSchema = <T,>(check: (v: Record<string, unknown>) => boolean): Schema<T> => ({ safeParse(value) {
  if (typeof value !== "object" || value === null) return { success: false };
  return check(value as Record<string, unknown>) ? { success: true, data: value as T } : { success: false };
} });
const StudentAiResponse: Schema<StudentAiChatResponse> = { safeParse(value) {
  if (typeof value !== "object" || value === null) return { success: false };
  const v = value as Record<string, unknown>;
  if (typeof v.conversationId !== "string" || typeof v.answer !== "string" ||
      typeof v.language !== "string" || typeof v.provider !== "string" ||
      typeof v.model !== "string" || typeof v.latency_ms !== "number" ||
      !Array.isArray(v.sources) || !v.sources.every((item) => typeof item === "string") ||
      !Array.isArray(v.limitations) || !v.limitations.every((item) => typeof item === "string")) {
    return { success: false };
  }
  return { success: true, data: value as StudentAiChatResponse };
} };
const ConversationListSchema: Schema<AiConversationSummary[]> = { safeParse(value) {
  if (!Array.isArray(value)) return { success: false };
  return { success: true, data: value as AiConversationSummary[] };
} };
const ConversationDetailSchema = objectSchema<AiConversationDetail>((v) => typeof v.id === "string" && typeof v.title === "string" && Array.isArray(v.messages));
const MemorySchema = objectSchema<AiMemory>((v) => typeof v.enabled === "boolean" && typeof v.memory === "object" && v.memory !== null);
const DeletedSchema = objectSchema<{deleted:boolean}>((v) => v.deleted === true);


const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const UNEXPECTED_MESSAGE = "Unexpected response from the server.";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type ApiClient = {
  getMe(): Promise<MeResponse>;
  getTerms(): Promise<TermsResponse>;
  getSections(termId: string): Promise<SectionsResponse>;
  getMyEnrollments(): Promise<EnrollmentsResponse>;
  getMyGrades(): Promise<GradesResponse>;
  getMyGpa(): Promise<StudentGpaResponse>;
  createAiConversation(): Promise<AiConversationSummary>;
  listAiConversations(): Promise<AiConversationSummary[]>;
  getAiConversation(id: string): Promise<AiConversationDetail>;
  deleteAiConversation(id: string): Promise<{deleted:boolean}>;
  getAiMemory(): Promise<AiMemory>;
  saveAiMemory(input: AiMemory): Promise<AiMemory>;
  chatWithStudentAssistant(input: { conversationId?: string; message: string; language: "auto" | "en" | "ar"; attachments?: AiAttachment[] }): Promise<StudentAiChatResponse>;
};

export type ApiClientOptions = {
  baseUrl: string;
  getAccessToken: () => Promise<string | null>;
  onUnauthorized?: () => void;
};

// The part of a Zod schema the client relies on, so the web app needs no direct Zod import.
type Schema<T> = {
  safeParse(data: unknown): { success: true; data: T } | { success: false };
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

export function createApiClient({ baseUrl, getAccessToken, onUnauthorized }: ApiClientOptions): ApiClient {
  async function request<T>(method: string, path: string, schema: Schema<T>, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    const token = await getAccessToken();
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "internal", GENERIC_MESSAGE);
    }

    // Any 401 reaches onUnauthorized, whatever the body holds.
    if (response.status === 401) onUnauthorized?.();

    const payload = await readJson(response);

    if (!response.ok) {
      const failure = ApiErrorBody.safeParse(payload);
      if (failure.success) {
        throw new ApiError(response.status, failure.data.error.code, failure.data.error.message);
      }
      throw new ApiError(response.status, "internal", GENERIC_MESSAGE);
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw new ApiError(response.status, "internal", UNEXPECTED_MESSAGE);
    return parsed.data;
  }

  return {
    getMe: () => request("GET", "/me", MeResponse),
    getTerms: () => request("GET", "/terms", TermsResponse),
    getSections: (termId) => request("GET", `/terms/${encodeURIComponent(termId)}/sections`, SectionsResponse),
    getMyEnrollments: () => request("GET", "/me/enrollments", EnrollmentsResponse),
    getMyGrades: () => request("GET", "/me/grades", GradesResponse),
    getMyGpa: () => request("GET", "/me/gpa", StudentGpaResponse),
    createAiConversation: () => request("POST", "/student-ai/conversations", objectSchema<AiConversationSummary>((v) => typeof v.id === "string" && typeof v.title === "string")),
    listAiConversations: () => request("GET", "/student-ai/conversations", ConversationListSchema),
    getAiConversation: (id) => request("GET", `/student-ai/conversations/${encodeURIComponent(id)}`, ConversationDetailSchema),
    deleteAiConversation: (id) => request("DELETE", `/student-ai/conversations/${encodeURIComponent(id)}`, DeletedSchema),
    getAiMemory: () => request("GET", "/student-ai/memory", MemorySchema),
    saveAiMemory: (input) => request("PUT", "/student-ai/memory", MemorySchema, input),
    chatWithStudentAssistant: (input) => request("POST", "/student-ai/chat", StudentAiResponse, input),
  };
}

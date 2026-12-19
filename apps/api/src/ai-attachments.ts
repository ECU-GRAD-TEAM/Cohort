import { z } from "zod";

/** Matches ChatRequest.attachments max_length=5 in services/academic-ai/app/main.py and .max(5) in the API routes. */
export const MAX_CONVERSATION_ATTACHMENTS = 5;

export const AttachmentBody = z.object({
  id: z.string().uuid(),
  kind: z.enum(["image", "file", "voice"]),
  name: z.string().trim().min(1).max(255),
  mimeType: z.enum([
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/plain",
    "text/csv",
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
    "audio/wav",
    "audio/mp4",
  ]),
  size: z.number().int().positive().max(20 * 1024 * 1024),
  storagePath: z.string().min(1).max(512),
}).strict();

export const StaffAttachmentBody = z.object({
  id: z.string().uuid(),
  kind: z.enum(["file", "image", "voice"]),
  name: z.string().trim().min(1).max(255),
  mimeType: z.enum([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "text/csv",
  ]),
  size: z.number().int().positive().max(20 * 1024 * 1024),
  storagePath: z.string().min(1).max(512),
}).strict();

export type ChatAttachment = z.infer<typeof AttachmentBody>;
export type StaffChatAttachment = z.infer<typeof StaffAttachmentBody>;

export type StoredAttachmentMessage = {
  role: string;
  attachments?: unknown;
};

export type AttachmentParser<T> = {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
};

/**
 * Merges current-turn attachments with valid attachments stored on earlier user messages of the
 * same conversation. Current-turn attachments come first, followed by earlier user messages from
 * most recent to oldest. Deduplicates by `storagePath` and keeps at most `limit` attachments.
 *
 * `earlierMessages` must be ordered chronologically (oldest first). Non-user messages and any
 * malformed stored entries that fail `schema` validation are ignored.
 */
export function mergeConversationAttachments(
  current: readonly ChatAttachment[],
  earlierMessages: readonly StoredAttachmentMessage[],
  options?: { limit?: number },
): ChatAttachment[];
export function mergeConversationAttachments<T extends { storagePath: string }>(
  current: readonly T[],
  earlierMessages: readonly StoredAttachmentMessage[],
  options: { schema: AttachmentParser<T>; limit?: number },
): T[];
export function mergeConversationAttachments<T extends { storagePath: string }>(
  current: readonly T[],
  earlierMessages: readonly StoredAttachmentMessage[],
  options?: { schema?: AttachmentParser<T>; limit?: number },
): T[] {
  const limit = options?.limit ?? MAX_CONVERSATION_ATTACHMENTS;
  if (limit <= 0) return [];
  const schema = (options?.schema ?? AttachmentBody) as AttachmentParser<T>;
  const merged: T[] = [];
  const seen = new Set<string>();

  const add = (attachment: T): boolean => {
    if (seen.has(attachment.storagePath)) return false;
    seen.add(attachment.storagePath);
    merged.push(attachment);
    return merged.length >= limit;
  };

  for (const attachment of current) {
    if (add(attachment)) return merged;
  }

  for (let i = earlierMessages.length - 1; i >= 0; i--) {
    const message = earlierMessages[i];
    if (!message || message.role !== "user" || !Array.isArray(message.attachments)) continue;
    const entries: readonly unknown[] = message.attachments;
    for (const raw of entries) {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) continue;
      if (add(parsed.data)) return merged;
    }
  }

  return merged;
}

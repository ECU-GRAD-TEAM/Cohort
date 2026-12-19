import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  MAX_CONVERSATION_ATTACHMENTS,
  mergeConversationAttachments,
  StaffAttachmentBody,
  type ChatAttachment,
} from "../src/ai-attachments.ts";

const attachment = (
  name: string,
  overrides: Partial<ChatAttachment> = {},
): ChatAttachment => ({
  id: randomUUID(),
  kind: "file",
  name,
  mimeType: "application/pdf",
  size: 1024,
  storagePath: `user-1/conv-1/${name}`,
  ...overrides,
});

it("returns current-turn attachments when there is no history", () => {
  const first = attachment("slides.pdf");
  const second = attachment("notes.txt", { mimeType: "text/plain" });

  expect(mergeConversationAttachments([], [])).toEqual([]);
  expect(mergeConversationAttachments([first, second], [])).toEqual([first, second]);
});

it("collects earlier user attachments most recent first when the current turn has none", () => {
  const oldest = attachment("week1.pdf");
  const middle = attachment("week2.pdf");
  const newest = attachment("week3.pdf");
  const assistantFile = attachment("assistant.pdf");

  const merged = mergeConversationAttachments([], [
    { role: "user", attachments: [oldest, middle] },
    { role: "assistant", attachments: [assistantFile] },
    { role: "user", attachments: [newest] },
  ]);

  expect(merged).toEqual([newest, oldest, middle]);
});

it("places current-turn attachments first and deduplicates by storagePath", () => {
  const earlierFirst = attachment("lecture1.pdf");
  const earlierShared = attachment("syllabus.pdf", { name: "syllabus-old.pdf", storagePath: "user-1/conv-1/syllabus.pdf" });
  const currentShared = attachment("syllabus.pdf", { name: "syllabus-current.pdf", storagePath: "user-1/conv-1/syllabus.pdf" });
  const currentNew = attachment("homework.pdf");

  const merged = mergeConversationAttachments(
    [currentShared, currentNew],
    [
      { role: "user", attachments: [earlierFirst] },
      { role: "user", attachments: [earlierShared] },
    ],
  );

  expect(merged).toEqual([currentShared, currentNew, earlierFirst]);
});

it("drops the oldest attachments beyond the limit without wasting slots on duplicates", () => {
  const a1 = attachment("a1.pdf");
  const a2 = attachment("a2.pdf");
  const a3 = attachment("a3.pdf");
  const a4 = attachment("a4.pdf");
  const a5 = attachment("a5.pdf");
  const a6 = attachment("a6.pdf");
  const a5Dup = attachment("a5-again.pdf", { storagePath: a5.storagePath });

  expect(MAX_CONVERSATION_ATTACHMENTS).toBe(5);

  const merged = mergeConversationAttachments(
    [a6],
    [
      { role: "user", attachments: [a1, a2] },
      { role: "user", attachments: [a3, a4] },
      { role: "user", attachments: [a5, a5Dup] },
    ],
  );

  expect(merged).toEqual([a6, a5, a3, a4, a1]);
});

it("ignores malformed stored attachment containers and entries without crashing", () => {
  const validEarlier = attachment("valid.pdf");
  const validCurrent = attachment("current.pdf");

  const merged = mergeConversationAttachments(
    [validCurrent],
    [
      { role: "user", attachments: null },
      { role: "user", attachments: "not-an-array" },
      { role: "user", attachments: { storagePath: "user-1/conv-1/obj.pdf" } },
      {
        role: "user",
        attachments: [
          null,
          42,
          { id: "not-a-uuid", kind: "file", name: "bad.pdf", mimeType: "application/pdf", size: 10, storagePath: "u/c/bad.pdf" },
          { ...attachment("huge.pdf"), size: 25 * 1024 * 1024 },
          { ...attachment("unknown-type.bin"), mimeType: "application/octet-stream" },
          { ...attachment("extra-field.pdf"), unexpected: true },
          validEarlier,
        ],
      },
    ],
  );

  expect(merged).toEqual([validCurrent, validEarlier]);
});

it("validates stored entries with the staff attachment schema when provided", () => {
  const pdf = attachment("rubric.pdf");
  const image = attachment("photo.png", { kind: "image", mimeType: "image/png" });

  const merged = mergeConversationAttachments(
    [],
    [{ role: "user", attachments: [image, pdf] }],
    { schema: StaffAttachmentBody },
  );

  expect(merged).toEqual([pdf]);
});

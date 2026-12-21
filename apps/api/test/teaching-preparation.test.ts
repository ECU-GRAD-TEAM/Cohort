import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); });

it("requires authentication for teaching preparation", async () => {
  const response = await t.app.inject({ method: "POST", url: "/teaching-staff-ai/teaching-preparation", payload: { sectionId: "00000000-0000-4000-8000-000000000001", topic: "Normalization" } });
  expect(response.statusCode).toBe(401);
});

it("rejects malformed teaching preparation requests before database access", async () => {
  const token = await t.tokenFor("00000000-0000-4000-8000-000000000002");
  const response = await t.app.inject({
    method: "POST", url: "/teaching-staff-ai/teaching-preparation",
    headers: { authorization: `Bearer ${token}` },
    payload: { sectionId: "not-a-uuid", topic: "x", durationMinutes: 500, unexpected: true },
  });
  expect(response.statusCode).toBe(400);
});

import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, ownerQuery, seedUniversity } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); await closeOwnerPool(); });

const get = async (sub: string) => t.app.inject({
  method: "GET",
  url: "/campus/map",
  headers: { authorization: `Bearer ${await t.tokenFor(sub)}` },
});

it("requires an authenticated university member", async () => {
  expect((await t.app.inject({ method: "GET", url: "/campus/map" })).statusCode).toBe(401);
});

it("returns only the caller's university buildings, rooms and mapped services", async () => {
  const [u, other] = await Promise.all([seedUniversity(), seedUniversity()]);
  await ownerQuery(
    `insert into public.map_features (tenant_id,kind,name,building_id,latitude,longitude)
     select $1,'service','Student Services',b.id,30.01,31.21
     from public.buildings b where b.tenant_id=$1 and b.code='B1'`,
    [u.tenantId],
  );
  await ownerQuery(
    `insert into public.buildings (tenant_id,code,name) values ($1,'B2','Other University Building')`,
    [other.tenantId],
  );

  const response = await get(u.users.student);
  expect(response.statusCode).toBe(200);
  expect(response.json().buildings).toHaveLength(1);
  expect(response.json().buildings[0]).toMatchObject({
    code: "B1",
    name: "Main Building",
    rooms: [expect.objectContaining({ code: "101", kind: "lecture_hall" })],
    features: [expect.objectContaining({ kind: "service", name: "Student Services", latitude: 30.01, longitude: 31.21 })],
  });
  expect(JSON.stringify(response.json())).not.toContain("Other University Building");
});

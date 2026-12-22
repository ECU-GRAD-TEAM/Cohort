import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp } from "./support/app.ts";
import { closeOwnerPool, enrol, ownerQuery, seedUniversity, type University } from "./support/db.ts";

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => { t = await createTestApp(); });
afterAll(async () => { await t.close(); await closeOwnerPool(); });

const get = async (sub: string, code: string) => t.app.inject({
  method: "GET",
  url: `/me/course-materials?code=${encodeURIComponent(code)}`,
  headers: { authorization: `Bearer ${await t.tokenFor(sub)}` },
});

/** A folder with one published file (two versions), one draft and one not-yet-released link. */
async function seedMaterials(u: University) {
  const [folder] = await ownerQuery<{ id: string }>(
    `insert into public.material_folders (tenant_id, offering_id, name, position)
     values ($1, $2, 'Lectures', 1) returning id`,
    [u.tenantId, u.offerings.cs101],
  );
  const [published] = await ownerQuery<{ id: string }>(
    `insert into public.materials (tenant_id, offering_id, folder_id, title, description, kind, is_published)
     values ($1, $2, $3, 'Week 1 slides', 'Intro to programming', 'file', true) returning id`,
    [u.tenantId, u.offerings.cs101, folder!.id],
  );
  await ownerQuery(
    `insert into public.material_versions (tenant_id, material_id, version, storage_path, content_type, size_bytes)
     values ($1, $2, 1, 'cs101/week1-v1.pdf', 'application/pdf', 1000),
            ($1, $2, 2, 'cs101/week1-v2.pdf', 'application/pdf', 2048)`,
    [u.tenantId, published!.id],
  );
  await ownerQuery(
    `insert into public.materials (tenant_id, offering_id, folder_id, title, kind, is_published)
     values ($1, $2, $3, 'Draft quiz notes', 'page', false),
            ($1, $2, $3, 'Next week reading', 'link', true)`,
    [u.tenantId, u.offerings.cs101, folder!.id],
  );
  await ownerQuery(
    `update public.materials set release_at = now() + interval '3 days' where tenant_id = $1 and title = 'Next week reading'`,
    [u.tenantId],
  );
}

it("requires a signed-in user and a course code", async () => {
  expect((await t.app.inject({ method: "GET", url: "/me/course-materials?code=CS101" })).statusCode).toBe(401);
  const u = await seedUniversity();
  expect((await t.app.inject({
    method: "GET", url: "/me/course-materials",
    headers: { authorization: `Bearer ${await t.tokenFor(u.users.student)}` },
  })).statusCode).toBe(400);
});

it("gives an enrolled student only the released, published materials, each at its latest version", async () => {
  const u = await seedUniversity();
  await seedMaterials(u);
  await enrol(u, u.users.student, "cs101");

  const response = await get(u.users.student, "CS101");
  expect(response.statusCode).toBe(200);
  expect(response.json().materials).toEqual([
    expect.objectContaining({
      title: "Week 1 slides", description: "Intro to programming", kind: "file", folder: "Lectures",
      published: true, version: 2, storagePath: "cs101/week1-v2.pdf", contentType: "application/pdf", sizeBytes: 2048,
    }),
  ]);
});

it("gives the course's teacher every material, drafts included, and nobody else anything", async () => {
  const u = await seedUniversity();
  await seedMaterials(u);

  const teacher = await get(u.users.teacher, "CS101");
  expect(teacher.statusCode).toBe(200);
  expect(teacher.json().materials.map((m: { title: string }) => m.title).sort())
    .toEqual(["Draft quiz notes", "Next week reading", "Week 1 slides"]);

  const outsider = await get(u.users.classmate, "CS101");
  expect(outsider.json().materials).toEqual([]);
  const otherCourse = await get(u.users.teacher, "CS201");
  expect(otherCourse.json().materials).toEqual([]);
});

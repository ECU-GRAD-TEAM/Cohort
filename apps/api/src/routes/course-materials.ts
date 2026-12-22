import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

const MaterialsQuery = z.object({ code: z.string().trim().min(1).max(32) }).strict();

type MaterialRow = {
  id: string; title: string; description: string | null; kind: string; folder: string | null;
  is_published: boolean; release_at: Date | null; updated_at: Date;
  version: number | null; storage_path: string | null; url: string | null;
  content_type: string | null; size_bytes: bigint | number | null;
};

export const courseMaterialRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  // A course's materials as the caller may see them: row-level security limits a student to the
  // published, released materials of offerings they are enrolled in, and a teacher to the
  // offerings they teach (drafts included). Each material comes with its latest version.
  api.get("/me/course-materials", { schema: { querystring: MaterialsQuery } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<MaterialRow[]>`
      select m.id::text as id, m.title, m.description, m.kind::text as kind, f.name as folder,
        m.is_published, m.release_at, m.updated_at,
        v.version, v.storage_path, v.url, v.content_type, v.size_bytes
      from public.materials m
      join public.course_offerings o on o.id=m.offering_id and o.tenant_id=m.tenant_id
      join public.courses c on c.id=o.course_id and c.tenant_id=o.tenant_id
      left join public.material_folders f on f.id=m.folder_id and f.tenant_id=m.tenant_id
      left join lateral (
        select mv.version, mv.storage_path, mv.url, mv.content_type, mv.size_bytes
        from public.material_versions mv
        where mv.material_id=m.id and mv.tenant_id=m.tenant_id
        order by mv.version desc limit 1
      ) v on true
      where c.code=${request.query.code} and m.tenant_id=(select private.tenant_id())
      order by f.position nulls last, f.name nulls last, m.created_at desc
      limit 400`;
    return {
      materials: rows.map((row) => ({
        id: row.id, title: row.title, description: row.description, kind: row.kind,
        folder: row.folder ?? "Unfiled", published: row.is_published,
        releaseAt: row.release_at?.toISOString() ?? null, updatedAt: row.updated_at.toISOString(),
        version: row.version, storagePath: row.storage_path, url: row.url,
        contentType: row.content_type, sizeBytes: row.size_bytes == null ? null : Number(row.size_bytes),
      })),
    };
  }));
};

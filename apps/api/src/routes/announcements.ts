import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const AnnouncementBody = z.object({
  title: z.string().trim().min(1).max(180),
  body: z.string().trim().min(1).max(10000),
  audience: z.enum(["tenant", "role"]),
  roleKey: z.enum(["student", "instructor"]).optional(),
  priority: z.enum(["normal", "important"]).default("normal"),
}).strict().superRefine((value, ctx) => {
  if (value.audience === "role" && !value.roleKey) ctx.addIssue({ code: "custom", path: ["roleKey"], message: "Choose a role audience." });
  if (value.audience === "tenant" && value.roleKey) ctx.addIssue({ code: "custom", path: ["roleKey"], message: "Role audience is not valid for a campus-wide announcement." });
});

type AnnouncementRow = {
  id: string; title: string; body: string; audience: string; role_key: string | null;
  priority: string; publish_at: Date; expires_at: Date | null; created_at: Date;
  author_name: string | null;
};

export const announcementRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/announcements", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<AnnouncementRow[]>`select a.id,a.title,a.body,a.audience::text,a.role_key,
      a.priority::text,a.publish_at,a.expires_at,a.created_at,p.display_name as author_name
      from public.announcements a
      left join public.person_profiles p on p.user_id=a.created_by and p.tenant_id=a.tenant_id
      where a.tenant_id=(select tenant_id from public.users where id=${request.user.sub}::uuid)
      and a.publish_at<=now() and (a.expires_at is null or a.expires_at>now())
      order by (a.priority = 'important') desc,a.publish_at desc limit 100`;
  }));

  api.post("/announcements", { schema: { body: AnnouncementBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<AnnouncementRow[]>`insert into public.announcements
      (tenant_id,audience,role_key,title,body,priority,created_by,publish_at)
      select u.tenant_id,${request.body.audience}::public.announcement_audience,
        ${request.body.roleKey ?? null},${request.body.title},${request.body.body},
        ${request.body.priority}::public.announcement_priority,u.id,now()
      from public.users u where u.id=${request.user.sub}::uuid
      returning id,title,body,audience::text,role_key,priority::text,publish_at,expires_at,created_at,null::text as author_name`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You do not have permission to publish this announcement.");
    return rows[0];
  }));
};


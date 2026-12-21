import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { ApiError } from "../errors.ts";

 type DirectoryRow = {
  id: string; email: string; user_type: string; status: string; institutional_id: string | null;
  display_name: string | null; department_name: string | null; faculty_name: string | null;
  role_keys: string[] | null; created_at: Date;
};

export const adminDirectoryRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();
  api.get("/admin/directory", async (request) => request.withDb(async (tx) => {
    const allowed = await tx.$queryRaw<Array<{ allowed: boolean }>>`select private.has_permission('users.manage') as allowed`;
    if (!allowed[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage university accounts.");
    const rows = await tx.$queryRaw<DirectoryRow[]>`select u.id, u.email, u.user_type::text, u.status::text,
      u.institutional_id, p.display_name, d.name as department_name, f.name as faculty_name,
      coalesce(array_agg(distinct r.key) filter (where r.key is not null), array[]::text[]) as role_keys,
      u.created_at
      from public.users u
      left join public.user_profiles p on p.user_id=u.id and p.tenant_id=u.tenant_id
      left join public.departments d on d.id=p.department_id and d.tenant_id=u.tenant_id
      left join public.faculties f on f.id=p.faculty_id and f.tenant_id=u.tenant_id
      left join public.user_roles ur on ur.user_id=u.id and ur.tenant_id=u.tenant_id
        and ur.status='active' and ur.revoked_at is null and ur.starts_at<=now()
        and (ur.ends_at is null or ur.ends_at>now())
      left join public.roles r on r.id=ur.role_id and r.tenant_id=u.tenant_id
      where u.tenant_id=(select private.tenant_id())
      group by u.id,p.display_name,d.name,f.name
      order by p.display_name nulls last,u.email limit 1000`;
    return { users: rows.map((row) => ({
      id: row.id, email: row.email, name: row.display_name || row.email,
      category: row.user_type === "student" ? "Student" : row.user_type === "teaching_staff" ? "Academic Staff" : "Administrator",
      lifecycle: row.status === "graduated" ? "Graduated" : row.status === "archived" ? "Archived" : row.status === "invited" ? "Admitted" : row.status === "suspended" ? "Suspended" : "Active",
      institutionalId: row.institutional_id, department: row.department_name || "Unassigned",
      faculty: row.faculty_name || "Unassigned", roles: row.role_keys || [], createdAt: row.created_at.toISOString(),
    })) };
  }));
};

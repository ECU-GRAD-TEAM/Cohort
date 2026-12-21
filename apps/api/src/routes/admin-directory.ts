import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { Tx } from "../db.ts";

const UserParams = z.object({ id: z.string().uuid() });
const AssignmentParams = z.object({ id: z.string().uuid(), assignmentId: z.string().uuid() });
const AssignRoleBody = z.object({ roleId: z.string().uuid() }).strict();
const UpdateUserStatusesBody = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(200),
  status: z.enum(["invited", "active", "suspended", "graduated", "archived"]),
}).strict().refine((value) => new Set(value.userIds).size === value.userIds.length, "Account IDs must be unique.");

type DirectoryRow = {
  id: string; email: string; user_type: string; status: string; institutional_id: string | null;
  display_name: string | null; department_name: string | null; faculty_name: string | null;
  role_keys: string[] | null; role_assignments: Array<{ assignmentId: string; roleId: string; key: string }> | null; created_at: Date;
};

async function requireAccountManager(tx: Tx) {
  const allowed = await tx.$queryRaw<Array<{ allowed: boolean }>>`select private.has_permission('users.manage') as allowed`;
  if (!allowed[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage university accounts.");
}

export const adminDirectoryRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/directory", async (request) => request.withDb(async (tx) => {
    await requireAccountManager(tx);
    const rows = await tx.$queryRaw<DirectoryRow[]>`select u.id, u.email, u.user_type::text, u.status::text,
      u.institutional_id, p.display_name, d.name as department_name, f.name as faculty_name,
      coalesce(array_agg(distinct r.key) filter (where r.key is not null), array[]::text[]) as role_keys,
      coalesce(jsonb_agg(distinct jsonb_build_object('assignmentId',ur.id,'roleId',r.id,'key',r.key)) filter (where r.id is not null), '[]'::jsonb) as role_assignments,
      u.created_at
      from public.users u
      left join public.user_profiles p on p.user_id=u.id and p.tenant_id=u.tenant_id
      left join public.departments d on d.id=p.department_id and d.tenant_id=u.tenant_id
      left join public.faculties f on f.id=p.faculty_id and f.tenant_id=u.tenant_id
      left join public.user_roles ur on ur.user_id=u.id and ur.tenant_id=u.tenant_id
        and ur.status='active' and ur.assignment_status='active' and ur.revoked_at is null and ur.starts_at<=now()
        and (ur.ends_at is null or ur.ends_at>now()) and ur.scope_type='university'
      left join public.roles r on r.id=ur.role_id and r.tenant_id=u.tenant_id and r.is_active
      where u.tenant_id=(select private.tenant_id())
      group by u.id,p.display_name,d.name,f.name
      order by p.display_name nulls last,u.email limit 1000`;
    return { users: rows.map((row) => ({
      id: row.id, email: row.email, name: row.display_name || row.email,
      // `user_type` is staff or non_staff; administrators are staff holding an administrator role.
      category: row.user_type === "non_staff" ? "Student"
        : (row.role_keys || []).some((key) => ["administrator", "it_officer"].includes(key)) ? "Administrator" : "Academic Staff",
      lifecycle: row.status === "graduated" ? "Graduated" : row.status === "archived" ? "Archived" : row.status === "invited" ? "Invited" : row.status === "suspended" ? "Suspended" : "Active",
      institutionalId: row.institutional_id, department: row.department_name || "Unassigned",
      faculty: row.faculty_name || "Unassigned", roles: row.role_keys || [], roleAssignments: row.role_assignments || [],
      createdAt: row.created_at.toISOString(),
    })) };
  }));

  api.patch("/admin/users/status", { schema: { body: UpdateUserStatusesBody } }, async (request) =>
    request.withDb(async (tx) => {
      await requireAccountManager(tx);
      if (request.body.userIds.includes(request.user.sub) && ["suspended", "archived"].includes(request.body.status)) {
        throw new ApiError(409, "conflict", "You cannot suspend or archive your own signed-in account.");
      }
      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        update public.users
        set status=${request.body.status}::public.account_status,updated_at=now()
        where tenant_id=(select private.tenant_id()) and id=any(${request.body.userIds}::uuid[])
        returning id,status::text as status`;
      if (rows.length !== request.body.userIds.length) {
        throw new ApiError(404, "not_found", "One or more accounts were not found in this university.");
      }
      return { updated: rows.length, users: rows };
    })
  );

  api.get("/admin/roles", async (request) => request.withDb(async (tx) => {
    await requireAccountManager(tx);
    return tx.$queryRaw<Array<{ id: string; key: string; name: string; description: string | null; isSystem: boolean }>>`
      select id,key,name,description,is_system as "isSystem"
      from public.roles where tenant_id=(select private.tenant_id()) and is_active
      order by is_system desc,name`;
  }));

  api.post("/admin/users/:id/roles", { schema: { params: UserParams, body: AssignRoleBody } }, async (request) =>
    request.withDb(async (tx) => {
      await requireAccountManager(tx);
      const target = await tx.$queryRaw<Array<{ id: string; email: string; status: string }>>`
        select id,email,status::text as status from public.users
        where id=${request.params.id}::uuid and tenant_id=(select private.tenant_id()) for update`;
      if (!target[0]) throw new ApiError(404, "not_found", "The account was not found.");
      if (target[0].status === "archived" || target[0].status === "suspended") {
        throw new ApiError(409, "conflict", "Roles cannot be assigned to suspended or archived accounts.");
      }
      const role = await tx.$queryRaw<Array<{ id: string; key: string; name: string }>>`
        select id,key,name from public.roles
        where id=${request.body.roleId}::uuid and tenant_id=(select private.tenant_id()) and is_active`;
      if (!role[0]) throw new ApiError(404, "not_found", "The active role was not found.");
      const existing = await tx.$queryRaw<Array<{ id: string }>>`
        select id from public.user_roles where user_id=${target[0].id}::uuid
          and role_id=${role[0].id}::uuid and tenant_id=(select private.tenant_id())
          and scope_type='university' and status='active' and assignment_status='active'
          and revoked_at is null and starts_at<=now() and (ends_at is null or ends_at>now())`;
      if (existing[0]) throw new ApiError(409, "conflict", "That role is already assigned.");
      const inserted = await tx.$queryRaw<Array<{ id: string }>>`
        insert into public.user_roles(user_id,role_id,tenant_id,granted_by,scope_type,scope_id,notes)
        values (${target[0].id}::uuid,${role[0].id}::uuid,(select private.tenant_id()),
          ${request.user.sub}::uuid,'university',null,'Assigned through administrator directory')
        returning id`;
      const assignment = inserted[0];
      if (!assignment) throw new ApiError(500, "internal", "Could not create the role assignment.");
      return { assignmentId: assignment.id, roleId: role[0].id, roleKey: role[0].key, roleName: role[0].name };
    }));

  api.delete("/admin/users/:id/roles/:assignmentId", { schema: { params: AssignmentParams } }, async (request) =>
    request.withDb(async (tx) => {
      await requireAccountManager(tx);
      const rows = await tx.$queryRaw<Array<{ id: string; role_id: string; role_key: string }>>`
        update public.user_roles ur set status='revoked',assignment_status='revoked',
          revoked_at=now(),revoked_by=${request.user.sub}::uuid
        from public.roles r
        where ur.id=${request.params.assignmentId}::uuid and ur.user_id=${request.params.id}::uuid
          and ur.role_id=r.id and ur.tenant_id=(select private.tenant_id())
          and r.tenant_id=ur.tenant_id and ur.scope_type='university'
          and ur.status='active' and ur.assignment_status='active' and ur.revoked_at is null
        returning ur.id,r.id as role_id,r.key as role_key`;
      if (!rows[0]) throw new ApiError(404, "not_found", "The active role assignment was not found.");

      return { revoked: true };
    }));
};

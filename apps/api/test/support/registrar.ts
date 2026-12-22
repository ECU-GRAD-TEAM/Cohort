import { randomUUID } from "node:crypto";
import { ownerQuery, seedUniversity, type University } from "./db.ts";

/** A staff account holding one university-scope role, e.g. `it_officer` (registrar) or `president`. */
export async function addStaff(v: University, role: string, name: string): Promise<string> {
  const id = randomUUID();
  await ownerQuery(
    `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at)
     values ($1, $2, $3::jsonb, $4::jsonb, now())`,
    [id, `${role}-${id.slice(0, 8)}@cohort.test`, JSON.stringify({ tenant_id: v.tenantId, user_type: "staff" }),
      JSON.stringify({ full_name: name })],
  );
  await ownerQuery(
    `insert into public.user_roles (user_id, role_id, tenant_id, assignment_status, starts_at)
     select $1, r.id, r.tenant_id, 'active', now() from public.roles r where r.tenant_id = $2 and r.key = $3`,
    [id, v.tenantId, role],
  );
  return id;
}

/**
 * A university with a registrar: an `it_officer`. New universities start with no permission
 * mappings, so the role is given the academic, enrolment and directory permissions that ECU's
 * `it_officer` holds in production.
 */
export async function seedWithRegistrar(options?: Parameters<typeof seedUniversity>[0]) {
  const v = await seedUniversity(options);
  await ownerQuery(
    `insert into public.role_permissions (role_id, tenant_id, permission_key)
     select r.id, r.tenant_id, p.key from public.roles r
     cross join (values ('academic.manage'), ('enrollment.manage'), ('users.manage')) as p(key)
     where r.tenant_id = $1 and r.key = 'it_officer'`,
    [v.tenantId],
  );
  return { v, registrar: await addStaff(v, "it_officer", "Rana Registrar") };
}

/** A weekly meeting for a course's L1 section, added as the database owner. */
export async function addMeeting(v: University, key: "cs101" | "cs201" | "ma101", day: number, startsAt: string, endsAt: string) {
  await ownerQuery(
    `insert into public.section_meetings (tenant_id, section_id, offering_id, day_of_week, starts_at, ends_at, meeting_type)
     values ($1, $2, $3, $4, $5, $6, 'lecture')`,
    [v.tenantId, v.sections[key], v.offerings[key], day, startsAt, endsAt],
  );
}

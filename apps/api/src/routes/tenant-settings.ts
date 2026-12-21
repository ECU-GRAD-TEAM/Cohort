import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const GovernanceBody = z.object({
  aiGovernance: z.object({
    studentAssistantEnabled: z.boolean(),
    examWindowLock: z.boolean(),
    staffGradingHitl: z.literal(true),
    adminExecutiveAiEnabled: z.literal(false),
    monthlyBudgetUsd: z.number().min(200).max(10000),
    disclosureText: z.string().max(2000),
  }).strict(),
  regulations: z.array(z.object({
    id: z.string().min(1).max(80),
    code: z.string().trim().min(2).max(40),
    title: z.string().trim().min(2).max(200),
    titleAr: z.string().trim().max(200),
    category: z.string().trim().min(2).max(80),
    version: z.string().trim().min(1).max(30),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(["Published", "Archived"]),
    summary: z.string().trim().min(8).max(5000),
    summaryAr: z.string().trim().max(5000),
  }).strict()).max(200),
}).strict();

const SettingsBody = z.object({
  name: z.string().trim().min(2).max(160),
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).nullable(),
  defaultLocale: z.string().trim().min(2).max(35).regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/)
    .refine((value) => {
      try { return Intl.DateTimeFormat.supportedLocalesOf([value]).length === 1; }
      catch { return false; }
    }, "Use a supported BCP 47 locale tag."),
  timezone: z.string().trim().min(1).max(80).refine((value) => {
    try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; }
    catch { return false; }
  }, "Use a valid IANA time zone."),
  minGroupSize: z.number().int().min(3).max(1000),
  maxCreditsPerTerm: z.number().min(1).max(99),
}).strict();

type TenantSettingsRow = {
  id: string; slug: string; name: string; country_code: string | null; data_region: string;
  default_locale: string; timezone: string; min_group_size: number; max_credits_per_term: number;
  status: string;
};

async function requireTenantSettingsManager(tx: import("../db.ts").Tx) {
  const rows = await tx.$queryRaw<{ allowed: boolean }[]>`
    select private.has_permission('tenant.settings.manage') as allowed`;
  if (!rows[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to manage university settings.");
}

const mapSettings = (row: TenantSettingsRow) => ({
  id: row.id, slug: row.slug, name: row.name, countryCode: row.country_code, dataRegion: row.data_region,
  defaultLocale: row.default_locale, timezone: row.timezone, minGroupSize: row.min_group_size,
  maxCreditsPerTerm: Number(row.max_credits_per_term), status: row.status,
});

export const tenantSettingsRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/admin/tenant-settings", async (request) => request.withDb(async (tx) => {
    await requireTenantSettingsManager(tx);
    const rows = await tx.$queryRaw<TenantSettingsRow[]>`
      select id::text as id,slug,name,country_code,data_region,default_locale,timezone,
        min_group_size,max_credits_per_term::float8 as max_credits_per_term,status::text as status
      from public.tenants where id=(select private.tenant_id()) limit 1`;
    if (!rows[0]) throw new ApiError(404, "not_found", "University settings were not found.");
    return { settings: mapSettings(rows[0]) };
  }));

  api.patch("/admin/tenant-settings", { schema: { body: SettingsBody } }, async (request) => request.withDb(async (tx) => {
    await requireTenantSettingsManager(tx);
    const rows = await tx.$queryRaw<TenantSettingsRow[]>`
      update public.tenants set name=${request.body.name},country_code=${request.body.countryCode},
        default_locale=${request.body.defaultLocale},timezone=${request.body.timezone},
        min_group_size=${request.body.minGroupSize},max_credits_per_term=${request.body.maxCreditsPerTerm},updated_at=now()
      where id=(select private.tenant_id())
      returning id::text as id,slug,name,country_code,data_region,default_locale,timezone,
        min_group_size,max_credits_per_term::float8 as max_credits_per_term,status::text as status`;
    if (!rows[0]) throw new ApiError(404, "not_found", "University settings were not found.");
    return { settings: mapSettings(rows[0]) };
  }));

  // The tenant JSON document stores the institution's governance register and AI policy.
  // Updating tenants is automatically captured by the append-only audit trigger.
  api.get("/admin/governance", async (request) => request.withDb(async (tx) => {
    await requireTenantSettingsManager(tx);
    const rows = await tx.$queryRaw<{ governance: unknown }[]> `
      select coalesce(settings->'cohort_governance', '{}'::jsonb) as governance
      from public.tenants where id=(select private.tenant_id()) limit 1`;
    return { governance: rows[0]?.governance ?? {} };
  }));

  api.patch("/admin/governance", { schema: { body: GovernanceBody } }, async (request) =>
    request.withDb(async (tx) => {
      await requireTenantSettingsManager(tx);
      const rows = await tx.$queryRaw<{ governance: unknown }[]> `
        update public.tenants
        set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{cohort_governance}',
          ${JSON.stringify(request.body)}::jsonb,true),updated_at=now()
        where id=(select private.tenant_id())
        returning settings->'cohort_governance' as governance`;
      if (!rows[0]) throw new ApiError(404, "not_found", "University settings were not found.");
      return { governance: rows[0].governance };
    })
  );

  api.get("/admin/audit-log", async (request) => request.withDb(async (tx) => {
    const permission = await tx.$queryRaw<{ allowed: boolean }[]> `
      select private.has_permission('audit.read') as allowed`;
    if (!permission[0]?.allowed) throw new ApiError(403, "forbidden", "You do not have permission to read the audit log.");
    const rows = await tx.$queryRaw<Array<{
      id: bigint; occurred_at: Date; actor: string | null; db_role: string; action: string;
      table_name: string | null; record_id: string | null; reason: string | null;
      old_data: unknown; new_data: unknown;
    }>> `
      select a.id,a.occurred_at,coalesce(actor_name.display_name,'System') as actor,a.db_role,
        a.action,a.table_name,a.record_id,a.reason,a.old_data,a.new_data
      from public.audit_log a
      left join lateral (
        select display_name from public.directory_names(array[a.actor_id]) limit 1
      ) actor_name on true
      where a.tenant_id=(select private.tenant_id())
      order by a.occurred_at desc,a.id desc limit 500`;
    return { entries: rows.map((row) => ({
      id: row.id.toString(), at: row.occurred_at.toISOString(), actor: row.actor || "System",
      role: row.db_role, action: row.action, target: [row.table_name, row.record_id].filter(Boolean).join(" · "),
      detail: row.reason || JSON.stringify(row.new_data ?? row.old_data ?? {}),
    })) };
  }));
};

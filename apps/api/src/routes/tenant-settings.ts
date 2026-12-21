import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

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
};

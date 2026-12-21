import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ApplicationParams = z.object({ id: z.string().uuid() });
const ParticipationBody = z.object({
  milestone: z.string().trim().min(2).max(120),
  details: z.string().trim().max(3000).optional().nullable(),
  hours: z.number().min(0).max(100000).optional().nullable(),
}).strict();
const CertificateBody = z.object({
  title: z.string().trim().min(2).max(180),
  certificateNumber: z.string().trim().min(3).max(100),
  issuedOn: z.string().date().optional(),
  verificationUrl: z.string().url().max(2000).optional().nullable(),
}).strict();

export const careerRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/careers/records", async (request) => request.withDb(async (tx) => {
    const participation = await tx.$queryRaw`
      select p.id,p.application_id,p.milestone,p.details,p.hours,p.recorded_at,
        o.title as opportunity_title,o.organization_name
      from public.internship_participation p
      join public.internship_applications a on a.id=p.application_id and a.tenant_id=p.tenant_id
      join public.internship_opportunities o on o.id=a.opportunity_id and o.tenant_id=a.tenant_id
      where p.tenant_id=private.tenant_id()
        and (a.student_id=${request.user.sub}::uuid or private.has_permission('careers.manage'))
      order by p.recorded_at desc limit 300`;
    const certificates = await tx.$queryRaw`
      select c.id,c.application_id,c.title,c.certificate_number,c.issued_on,c.verification_url,c.created_at,
        o.title as opportunity_title,o.organization_name
      from public.internship_certificates c
      join public.internship_applications a on a.id=c.application_id and a.tenant_id=c.tenant_id
      join public.internship_opportunities o on o.id=a.opportunity_id and o.tenant_id=a.tenant_id
      where c.tenant_id=private.tenant_id()
        and (a.student_id=${request.user.sub}::uuid or private.has_permission('careers.manage'))
      order by c.issued_on desc,c.created_at desc limit 300`;
    return { participation, certificates };
  }));

  api.post("/careers/applications/:id/participation", { schema: { params: ApplicationParams, body: ParticipationBody } },
    async (request) => request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        insert into public.internship_participation
          (tenant_id,application_id,milestone,details,hours,recorded_by)
        select private.tenant_id(),a.id,${request.body.milestone},${request.body.details ?? null},
          ${request.body.hours ?? null},${request.user.sub}::uuid
        from public.internship_applications a
        where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
          and private.has_permission('careers.manage')
          and a.status='shortlisted'
        returning id`;
      if (!rows[0]) throw new ApiError(404, "not_found", "An eligible application was not found.");
      return rows[0];
    }));

  api.post("/careers/applications/:id/certificates", { schema: { params: ApplicationParams, body: CertificateBody } },
    async (request) => request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        insert into public.internship_certificates
          (tenant_id,application_id,title,certificate_number,issued_on,verification_url,created_by)
        select private.tenant_id(),a.id,${request.body.title},${request.body.certificateNumber},
          ${request.body.issuedOn ?? new Date().toISOString().slice(0,10)},
          ${request.body.verificationUrl ?? null},${request.user.sub}::uuid
        from public.internship_applications a
        where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
          and private.has_permission('careers.manage')
          and a.status='shortlisted'
        returning id`;
      if (!rows[0]) throw new ApiError(404, "not_found", "An eligible application was not found.");
      return rows[0];
    }));
};
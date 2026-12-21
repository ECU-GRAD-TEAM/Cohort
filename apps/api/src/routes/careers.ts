import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ApplicationParams = z.object({ id: z.string().uuid() });
const CertificateParams = z.object({ id: z.string().uuid() });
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
const CertificateSubmissionBody = z.object({
  title: z.string().trim().min(2).max(180),
  attachmentPath: z.string().min(10).max(600),
  attachmentName: z.string().trim().min(1).max(255),
  attachmentMimeType: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
}).strict();
const CertificateReviewBody = z.object({
  status: z.enum(["approved", "rejected"]),
  weeks: z.number().int().min(1).max(520).optional(),
  certificateNumber: z.string().trim().min(3).max(100).optional().nullable(),
  rejectionReason: z.string().trim().max(2000).optional().nullable(),
}).strict().superRefine((value, context) => {
  if (value.status === "approved" && value.weeks == null) {
    context.addIssue({ code: "custom", path: ["weeks"], message: "Approved certificates require a duration in weeks." });
  }
});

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
        c.status,c.weeks,c.attachment_path,c.attachment_name,c.attachment_mime_type,
        c.submitted_at,c.reviewed_by,c.reviewed_at,c.rejection_reason,c.created_by,
        a.student_id,o.title as opportunity_title,o.organization_name
      from public.internship_certificates c
      join public.internship_applications a on a.id=c.application_id and a.tenant_id=c.tenant_id
      join public.internship_opportunities o on o.id=a.opportunity_id and o.tenant_id=a.tenant_id
      where c.tenant_id=private.tenant_id()
        and (a.student_id=${request.user.sub}::uuid or private.has_permission('careers.manage'))
      order by coalesce(c.submitted_at,c.created_at) desc limit 300`;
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
          and private.has_permission('careers.manage') and a.status='shortlisted'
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
          and private.has_permission('careers.manage') and a.status='shortlisted'
        returning id`;
      if (!rows[0]) throw new ApiError(404, "not_found", "An eligible application was not found.");
      return rows[0];
    }));

  api.post("/careers/applications/:id/certificate-submissions",
    { schema: { params: ApplicationParams, body: CertificateSubmissionBody } },
    async (request) => request.withDb(async (tx) => {
      const { attachmentPath } = request.body;
      const prefix = `${request.user.sub}/${request.params.id}/`;
      if (!attachmentPath.startsWith(prefix) || attachmentPath.includes("..") || attachmentPath.includes("\\")) {
        throw new ApiError(400, "invalid_request", "Certificate attachment path is invalid.");
      }
      const rows = await tx.$queryRaw<{ id: string }[]>`
        insert into public.internship_certificates
          (tenant_id,application_id,title,certificate_number,issued_on,created_by,
           status,attachment_path,attachment_name,attachment_mime_type,submitted_at)
        select private.tenant_id(),a.id,${request.body.title},null,null,${request.user.sub}::uuid,
          'pending',${attachmentPath},${request.body.attachmentName},${request.body.attachmentMimeType},now()
        from public.internship_applications a
        where a.id=${request.params.id}::uuid and a.tenant_id=private.tenant_id()
          and a.student_id=${request.user.sub}::uuid and a.status='shortlisted'
        returning id`;
      if (!rows[0]) throw new ApiError(404, "not_found", "An eligible training record was not found.");
      return rows[0];
    }));

  api.patch("/careers/certificates/:id/review",
    { schema: { params: CertificateParams, body: CertificateReviewBody } },
    async (request) => request.withDb(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        update public.internship_certificates
        set status=${request.body.status},
            weeks=${request.body.status === "approved" ? request.body.weeks ?? null : null},
            certificate_number=${request.body.certificateNumber ?? null},
            rejection_reason=${request.body.status === "rejected" ? request.body.rejectionReason ?? null : null},
            reviewed_by=${request.user.sub}::uuid,
            reviewed_at=now()
        where id=${request.params.id}::uuid
          and tenant_id=private.tenant_id()
          and status='pending'
          and private.has_permission('careers.manage')
        returning id`;
      if (!rows[0]) throw new ApiError(404, "not_found", "A pending certificate submission was not found.");
      return rows[0];
    }));
};

-- Enforce verified duration for approved student-submitted evidence and prevent duplicate pending submissions.
alter table public.internship_certificates
  add constraint internship_certificate_approved_submission_has_weeks
  check (status <> 'approved' or attachment_path is null or weeks is not null);

create unique index internship_certificates_one_pending_per_application_idx
  on public.internship_certificates (tenant_id, application_id)
  where status = 'pending';

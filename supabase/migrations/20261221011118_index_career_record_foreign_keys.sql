-- Cover the exact composite foreign-key column order for career history records.
create index if not exists internship_participation_application_fk_idx
  on public.internship_participation (application_id, tenant_id);
create index if not exists internship_participation_recorded_by_fk_idx
  on public.internship_participation (recorded_by, tenant_id);
create index if not exists internship_certificates_application_fk_idx
  on public.internship_certificates (application_id, tenant_id);
create index if not exists internship_certificates_created_by_fk_idx
  on public.internship_certificates (created_by, tenant_id);
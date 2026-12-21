-- Cover the certificate reviewer foreign key and keep review updates efficient.
create index internship_certificates_reviewed_by_tenant_idx
  on public.internship_certificates (reviewed_by, tenant_id)
  where reviewed_by is not null;

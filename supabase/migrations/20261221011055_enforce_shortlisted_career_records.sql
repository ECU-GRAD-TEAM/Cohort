-- Restrict participation records and certificate issuance to shortlisted applications
-- at the database policy layer, including direct Data API access.
drop policy "career managers manage participation history"
  on public.internship_participation;
create policy "career managers manage participation history"
  on public.internship_participation for all to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (select private.has_permission('careers.manage'))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and recorded_by = (select auth.uid())
    and (select private.has_permission('careers.manage'))
    and exists (
      select 1 from public.internship_applications a
      where a.id = application_id
        and a.tenant_id = internship_participation.tenant_id
        and a.status = 'shortlisted'
    )
  );

drop policy "career managers issue internship certificates"
  on public.internship_certificates;
create policy "career managers issue internship certificates"
  on public.internship_certificates for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and created_by = (select auth.uid())
    and (select private.has_permission('careers.manage'))
    and exists (
      select 1 from public.internship_applications a
      where a.id = application_id
        and a.tenant_id = internship_certificates.tenant_id
        and a.status = 'shortlisted'
    )
  );
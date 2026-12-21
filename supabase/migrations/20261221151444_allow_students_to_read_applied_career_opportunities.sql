-- Keep opportunity details available to students for their own historical applications.
create policy "applicants read their internship opportunity history"
  on public.internship_opportunities for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and exists (
      select 1
      from public.internship_applications a
      where a.opportunity_id = internship_opportunities.id
        and a.tenant_id = internship_opportunities.tenant_id
        and a.student_id = (select auth.uid())
    )
  );

-- Allow a student to clean up an orphaned upload if the metadata insert fails.
drop policy if exists "students delete own pending internship certificate attachments" on storage.objects;
create policy "students delete own internship certificate uploads"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'internship-certificates'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.internship_applications a
      where a.id = ((storage.foldername(name))[2])::uuid
        and a.student_id = (select auth.uid())
        and a.tenant_id = (select private.tenant_id())
    )
  );

alter table public.internship_certificates
  drop constraint if exists internship_certificate_attachment_path_shape;
alter table public.internship_certificates
  add constraint internship_certificate_attachment_path_shape
  check (
    attachment_path is null
    or (
      left(attachment_path, 1) <> '/'
      and position('..' in attachment_path) = 0
      and position(chr(92) in attachment_path) = 0
    )
  );

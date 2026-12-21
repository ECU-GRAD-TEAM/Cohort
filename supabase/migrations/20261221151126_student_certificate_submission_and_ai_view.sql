-- Student-submitted internship/training certificates with administrator review.
alter table public.internship_certificates
  add column status text not null default 'approved'
    check (status in ('pending', 'approved', 'rejected')),
  add column weeks integer check (weeks is null or weeks between 1 and 520),
  add column attachment_path text,
  add column attachment_name text,
  add column attachment_mime_type text,
  add column submitted_at timestamptz,
  add column reviewed_by uuid,
  add column reviewed_at timestamptz,
  add column rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 2000);

alter table public.internship_certificates
  alter column certificate_number drop not null,
  alter column issued_on drop not null,
  alter column issued_on drop default;

alter table public.internship_certificates
  add constraint internship_certificate_attachment_required
    check (
      (attachment_path is null and attachment_name is null and attachment_mime_type is null)
      or
      (attachment_path is not null and attachment_name is not null and attachment_mime_type is not null)
    ),
  add constraint internship_certificate_attachment_path_shape
    check (attachment_path is null or attachment_path !~ '(^/|\\.\\.|\\\\)'),
  add constraint internship_certificate_student_submission_fields
    check (
      status = 'approved' or (attachment_path is not null and submitted_at is not null)
    ),
  add constraint internship_certificate_review_fields
    check (
      status = 'pending'
      or (reviewed_by is not null and reviewed_at is not null)
      or (status = 'approved' and attachment_path is null)
    );

alter table public.internship_certificates drop constraint if exists internship_certificates_tenant_id_certificate_number_key;
drop index if exists public.internship_certificates_tenant_id_certificate_number_key;
create unique index internship_certificates_number_unique
  on public.internship_certificates (tenant_id, certificate_number)
  where certificate_number is not null;
create index internship_certificates_review_queue_idx
  on public.internship_certificates (tenant_id, status, submitted_at desc);

alter table public.internship_certificates
  add constraint internship_certificates_reviewed_by_tenant_fk
  foreign key (reviewed_by, tenant_id) references public.users(id, tenant_id);

create policy "students submit own internship certificates"
  on public.internship_certificates for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and created_by = (select auth.uid())
    and status = 'pending'
    and certificate_number is null
    and issued_on is null
    and weeks is null
    and attachment_path is not null
    and submitted_at is not null
    and reviewed_by is null
    and reviewed_at is null
    and exists (
      select 1
      from public.internship_applications a
      where a.id = application_id
        and a.tenant_id = internship_certificates.tenant_id
        and a.student_id = (select auth.uid())
        and a.status = 'shortlisted'
    )
  );

create policy "career managers review submitted internship certificates"
  on public.internship_certificates for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and status = 'pending'
    and (select private.has_permission('careers.manage'))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and status in ('approved', 'rejected')
    and reviewed_by = (select auth.uid())
    and reviewed_at is not null
    and (select private.has_permission('careers.manage'))
    and exists (
      select 1
      from public.internship_applications a
      where a.id = application_id
        and a.tenant_id = internship_certificates.tenant_id
        and a.status = 'shortlisted'
    )
  );

grant select, insert, update on public.internship_certificates to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'internship-certificates',
  'internship-certificates',
  false,
  20971520,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "students upload own internship certificate attachments"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'internship-certificates'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.internship_applications a
      where a.id = ((storage.foldername(name))[2])::uuid
        and a.student_id = (select auth.uid())
        and a.tenant_id = (select private.tenant_id())
        and a.status = 'shortlisted'
    )
  );

create policy "students and career managers read internship certificate attachments"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'internship-certificates'
    and (
      (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
          select 1
          from public.internship_applications a
          where a.id = ((storage.foldername(name))[2])::uuid
            and a.student_id = (select auth.uid())
            and a.tenant_id = (select private.tenant_id())
        )
      )
      or (
        (select private.has_permission('careers.manage'))
        and exists (
          select 1
          from public.internship_applications a
          where a.id = ((storage.foldername(name))[2])::uuid
            and a.tenant_id = (select private.tenant_id())
        )
      )
    )
  );

create policy "students delete own pending internship certificate attachments"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'internship-certificates'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.internship_certificates c
      join public.internship_applications a
        on a.id = c.application_id and a.tenant_id = c.tenant_id
      where c.attachment_path = objects.name
        and c.status = 'pending'
        and a.student_id = (select auth.uid())
        and c.tenant_id = (select private.tenant_id())
    )
  );

create or replace view public.student_career_records
with (security_invoker = true)
as
select
  c.id as certificate_id,
  c.application_id,
  c.title as certificate_title,
  c.certificate_number,
  c.issued_on,
  c.status,
  c.weeks,
  c.submitted_at,
  c.reviewed_at,
  c.rejection_reason,
  c.attachment_name,
  o.opportunity_type,
  o.title as opportunity_title,
  o.organization_name
from public.internship_certificates c
join public.internship_applications a
  on a.id = c.application_id and a.tenant_id = c.tenant_id
join public.internship_opportunities o
  on o.id = a.opportunity_id and o.tenant_id = a.tenant_id
where c.tenant_id = (select private.tenant_id())
  and a.student_id = (select auth.uid());

grant select on public.student_career_records to authenticated;

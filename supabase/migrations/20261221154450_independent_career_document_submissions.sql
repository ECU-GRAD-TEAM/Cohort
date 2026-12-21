-- Independent student uploads for certificates and training forms.
create table public.career_document_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  document_type text not null check (document_type in ('certificate', 'training_form')),
  title text not null check (length(btrim(title)) between 1 and 180),
  attachment_path text not null,
  attachment_name text not null check (length(btrim(attachment_name)) between 1 and 255),
  attachment_mime_type text not null check (attachment_mime_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp'
  )),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 2000),
  created_at timestamptz not null default now(),
  constraint career_document_submissions_student_tenant_fk
    foreign key (student_id, tenant_id) references public.users(id, tenant_id),
  constraint career_document_submissions_reviewer_tenant_fk
    foreign key (reviewed_by, tenant_id) references public.users(id, tenant_id),
  constraint career_document_submissions_path_shape
    check (left(attachment_path, length(student_id::text || '/' || id::text || '/')) = student_id::text || '/' || id::text || '/'),
  constraint career_document_submissions_review_state
    check (
      (status = 'pending' and reviewed_by is null and reviewed_at is null)
      or (status in ('approved', 'rejected') and reviewed_by is not null and reviewed_at is not null)
    )
);

create index career_document_submissions_student_idx
  on public.career_document_submissions (tenant_id, student_id, submitted_at desc);
create index career_document_submissions_review_queue_idx
  on public.career_document_submissions (tenant_id, status, submitted_at desc);

alter table public.career_document_submissions enable row level security;

create policy "students and career managers read independent career documents"
  on public.career_document_submissions for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (
      student_id = (select auth.uid())
      or (select private.has_permission('careers.manage'))
    )
  );

create policy "non staff students submit independent career documents"
  on public.career_document_submissions for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and student_id = (select auth.uid())
    and not (select private.is_staff_user((select auth.uid())))
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and rejection_reason is null
  );

create policy "career managers review independent career documents"
  on public.career_document_submissions for update to authenticated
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
  );

grant select, insert on public.career_document_submissions to authenticated;
grant update (status, reviewed_by, reviewed_at, rejection_reason)
  on public.career_document_submissions to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'career-document-submissions',
  'career-document-submissions',
  false,
  20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "students upload own independent career documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'career-document-submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and not (select private.is_staff_user((select auth.uid())))
  );

create policy "students and career managers read independent career documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'career-document-submissions'
    and exists (
      select 1
      from public.career_document_submissions s
      where s.attachment_path = objects.name
        and s.tenant_id = (select private.tenant_id())
        and (
          s.student_id = (select auth.uid())
          or (select private.has_permission('careers.manage'))
        )
    )
  );

create policy "students clean up own unsubmitted career documents"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'career-document-submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (
      select 1 from public.career_document_submissions s
      where s.attachment_path = objects.name
        and s.tenant_id = (select private.tenant_id())
    )
  );

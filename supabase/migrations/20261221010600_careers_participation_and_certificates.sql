-- Durable participation history and certificates for accepted career applications.
create table public.internship_participation (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  application_id uuid not null,
  milestone text not null check (length(btrim(milestone)) between 2 and 120),
  details text check (details is null or length(details) <= 3000),
  hours numeric(7,2) check (hours is null or hours between 0 and 100000),
  recorded_by uuid not null,
  recorded_at timestamptz not null default now(),
  foreign key (application_id, tenant_id)
    references public.internship_applications(id, tenant_id) on delete cascade,
  foreign key (recorded_by, tenant_id)
    references public.users(id, tenant_id)
);
create index internship_participation_application_idx
  on public.internship_participation (tenant_id, application_id, recorded_at desc);

create table public.internship_certificates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  application_id uuid not null,
  title text not null check (length(btrim(title)) between 2 and 180),
  certificate_number text not null check (length(btrim(certificate_number)) between 3 and 100),
  issued_on date not null default current_date,
  verification_url text check (verification_url is null or verification_url ~ '^https?://'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, certificate_number),
  foreign key (application_id, tenant_id)
    references public.internship_applications(id, tenant_id) on delete cascade,
  foreign key (created_by, tenant_id)
    references public.users(id, tenant_id)
);
create index internship_certificates_application_idx
  on public.internship_certificates (tenant_id, application_id, issued_on desc);

alter table public.internship_participation enable row level security;
alter table public.internship_certificates enable row level security;

create policy "students and career managers read participation history"
  on public.internship_participation for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and exists (
      select 1 from public.internship_applications a
      where a.id = application_id and a.tenant_id = internship_participation.tenant_id
        and (a.student_id = (select auth.uid()) or (select private.has_permission('careers.manage')))
    )
  );
create policy "career managers manage participation history"
  on public.internship_participation for all to authenticated
  using (tenant_id = (select private.tenant_id()) and (select private.has_permission('careers.manage')))
  with check (
    tenant_id = (select private.tenant_id())
    and recorded_by = (select auth.uid())
    and (select private.has_permission('careers.manage'))
  );

create policy "students and career managers read internship certificates"
  on public.internship_certificates for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and exists (
      select 1 from public.internship_applications a
      where a.id = application_id and a.tenant_id = internship_certificates.tenant_id
        and (a.student_id = (select auth.uid()) or (select private.has_permission('careers.manage')))
    )
  );
create policy "career managers issue internship certificates"
  on public.internship_certificates for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and created_by = (select auth.uid())
    and (select private.has_permission('careers.manage'))
  );

grant select, insert, update, delete on public.internship_participation to authenticated;
grant select, insert on public.internship_certificates to authenticated;
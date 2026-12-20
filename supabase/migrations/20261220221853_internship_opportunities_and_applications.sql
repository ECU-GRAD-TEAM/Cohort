-- Multi-tenant internship and training opportunity board with student applications.
create table public.internship_opportunities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  opportunity_type text not null default 'internship'
    check (opportunity_type in ('internship', 'training', 'co_op', 'graduate_program')),
  title text not null check (length(btrim(title)) between 3 and 180),
  organization_name text not null check (length(btrim(organization_name)) between 2 and 180),
  description text not null check (length(btrim(description)) between 20 and 12000),
  location_text text,
  work_mode text not null default 'on_site' check (work_mode in ('on_site', 'hybrid', 'remote')),
  is_paid boolean not null default false,
  compensation_text text,
  eligibility_text text,
  required_skills text[] not null default '{}',
  starts_on date,
  ends_on date,
  application_deadline timestamptz,
  application_url text,
  contact_email text,
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id),
  foreign key (created_by, tenant_id) references public.users(id, tenant_id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (application_url is null or application_url ~ '^https?://'),
  check (contact_email is null or contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
);

create index internship_opportunities_tenant_status_deadline_idx
  on public.internship_opportunities (tenant_id, status, application_deadline);
create index internship_opportunities_tenant_type_idx
  on public.internship_opportunities (tenant_id, opportunity_type);

create table public.internship_applications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  opportunity_id uuid not null,
  student_id uuid not null,
  statement text not null check (length(btrim(statement)) between 30 and 5000),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'shortlisted', 'rejected', 'withdrawn')),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  unique (opportunity_id, student_id),
  unique (id, tenant_id),
  foreign key (opportunity_id, tenant_id)
    references public.internship_opportunities(id, tenant_id) on delete cascade,
  foreign key (student_id, tenant_id)
    references public.users(id, tenant_id) on delete cascade,
  foreign key (reviewed_by, tenant_id)
    references public.users(id, tenant_id),
  check (
    (status in ('submitted', 'withdrawn') and reviewed_by is null and reviewed_at is null)
    or (status in ('under_review', 'shortlisted', 'rejected') and reviewed_by is not null and reviewed_at is not null)
  )
);

create index internship_applications_student_idx
  on public.internship_applications (tenant_id, student_id, submitted_at desc);
create index internship_applications_opportunity_idx
  on public.internship_applications (tenant_id, opportunity_id, status);

alter table public.internship_opportunities enable row level security;
alter table public.internship_applications enable row level security;

insert into public.permissions(key, description)
values ('careers.manage', 'Create, publish and manage internship and training opportunities and review applications.')
on conflict (key) do update set description = excluded.description;

-- Preserve the existing career-office/event-manager access model without granting
-- the new permission to unrelated roles.
insert into public.role_permissions(role_id, tenant_id, permission_key)
select rp.role_id, rp.tenant_id, 'careers.manage'
from public.role_permissions rp
where rp.permission_key = 'events.manage'
on conflict do nothing;

create policy "members read published internship opportunities"
  on public.internship_opportunities for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (status = 'published' or created_by = (select auth.uid())
      or (select private.has_permission('careers.manage')))
  );

create policy "career managers create internship opportunities"
  on public.internship_opportunities for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and created_by = (select auth.uid())
    and (select private.has_permission('careers.manage'))
  );

create policy "career managers update internship opportunities"
  on public.internship_opportunities for update to authenticated
  using (tenant_id = (select private.tenant_id()) and (select private.has_permission('careers.manage')))
  with check (tenant_id = (select private.tenant_id()) and (select private.has_permission('careers.manage')));

create policy "career managers delete draft internship opportunities"
  on public.internship_opportunities for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and status = 'draft'
    and (select private.has_permission('careers.manage'))
  );

create policy "students and career managers read internship applications"
  on public.internship_applications for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (student_id = (select auth.uid()) or (select private.has_permission('careers.manage')))
  );

create policy "students apply to published open opportunities"
  on public.internship_applications for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and student_id = (select auth.uid())
    and not private.is_staff_user((select auth.uid()))
    and status = 'submitted'
    and reviewed_by is null
    and reviewed_at is null
    and exists (
      select 1 from public.internship_opportunities o
      where o.id = opportunity_id
        and o.tenant_id = internship_applications.tenant_id
        and o.status = 'published'
        and (o.application_deadline is null or o.application_deadline >= now())
    )
  );

create policy "students withdraw own internship applications"
  on public.internship_applications for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and student_id = (select auth.uid())
    and status in ('submitted', 'under_review')
  )
  with check (
    tenant_id = (select private.tenant_id())
    and student_id = (select auth.uid())
    and status = 'withdrawn'
    and reviewed_by is null
    and reviewed_at is null
  );

create policy "career managers review internship applications"
  on public.internship_applications for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (select private.has_permission('careers.manage'))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and (select private.has_permission('careers.manage'))
    and reviewed_by = (select auth.uid())
    and reviewed_at is not null
    and status in ('under_review', 'shortlisted', 'rejected')
  );

grant select, insert, update, delete on public.internship_opportunities to authenticated;
grant select, insert, update on public.internship_applications to authenticated;

-- Keep application identity and the student's statement immutable after submission.
create or replace function private.guard_internship_application_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select private.has_permission('careers.manage')) then
    if new.id is distinct from old.id
      or new.tenant_id is distinct from old.tenant_id
      or new.opportunity_id is distinct from old.opportunity_id
      or new.student_id is distinct from old.student_id
      or new.statement is distinct from old.statement
      or new.submitted_at is distinct from old.submitted_at then
      raise exception 'Application identity and submitted statement are immutable';
    end if;
    if new.status not in ('under_review', 'shortlisted', 'rejected')
      or new.reviewed_by is distinct from (select auth.uid())
      or new.reviewed_at is null then
      raise exception 'Career managers must record their review decision';
    end if;
  else
    if new.id is distinct from old.id
      or new.tenant_id is distinct from old.tenant_id
      or new.opportunity_id is distinct from old.opportunity_id
      or new.student_id is distinct from old.student_id
      or new.statement is distinct from old.statement
      or new.submitted_at is distinct from old.submitted_at
      or new.status <> 'withdrawn'
      or old.status not in ('submitted', 'under_review')
      or new.reviewed_by is not null
      or new.reviewed_at is not null then
      raise exception 'Students may only withdraw their own application';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger internship_application_update_guard
before update on public.internship_applications
for each row execute function private.guard_internship_application_update();


create or replace function public.can_manage_careers()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.has_permission('careers.manage');
$$;
grant execute on function public.can_manage_careers() to authenticated;

-- Persistent, tenant-isolated academic petitions and private staff review notes.
create table public.academic_petitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete restrict,
  petition_type text not null check (petition_type in (
    'course_overload', 'grade_review', 'attendance_excuse', 'profile_correction'
  )),
  detail text not null check (char_length(btrim(detail)) between 10 and 4000),
  status text not null default 'submitted' check (status in (
    'submitted', 'under_review', 'needs_information', 'approved', 'rejected', 'withdrawn'
  )),
  assigned_to uuid references public.users(id) on delete set null,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 2000),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);

create index academic_petitions_student_created_idx
  on public.academic_petitions (tenant_id, student_id, created_at desc);
create index academic_petitions_review_queue_idx
  on public.academic_petitions (tenant_id, status, created_at desc);

alter table public.academic_petitions enable row level security;
grant select, insert, update on public.academic_petitions to authenticated;

create policy academic_petitions_student_read_own
on public.academic_petitions for select to authenticated
using (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));

create policy academic_petitions_manager_read
on public.academic_petitions for select to authenticated
using (tenant_id = (select private.tenant_id()) and (select private.has_permission('academic.manage')));

create policy academic_petitions_student_create_own
on public.academic_petitions for insert to authenticated
with check (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid())
  and status = 'submitted' and assigned_to is null and resolved_at is null);

create policy academic_petitions_manager_update
on public.academic_petitions for update to authenticated
using (tenant_id = (select private.tenant_id()) and (select private.has_permission('academic.manage')))
with check (tenant_id = (select private.tenant_id()) and (select private.has_permission('academic.manage')));

create table public.academic_petition_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  petition_id uuid not null,
  author_id uuid not null references public.users(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (petition_id, tenant_id) references public.academic_petitions(id, tenant_id) on delete cascade
);

create index academic_petition_notes_created_idx
  on public.academic_petition_notes (tenant_id, petition_id, created_at);

alter table public.academic_petition_notes enable row level security;
grant select, insert on public.academic_petition_notes to authenticated;

create policy academic_petition_notes_manager_read
on public.academic_petition_notes for select to authenticated
using (tenant_id = (select private.tenant_id()) and (select private.has_permission('academic.manage')));

create policy academic_petition_notes_manager_create
on public.academic_petition_notes for insert to authenticated
with check (tenant_id = (select private.tenant_id()) and author_id = (select auth.uid())
  and (select private.has_permission('academic.manage')));

-- Enforce same-tenant student, assignee and note-author relationships even for direct authenticated SQL.
create function private.enforce_academic_petition_tenant_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'academic_petitions' then
    if tg_op = 'UPDATE' and new.status <> old.status then
      if old.status in ('approved','rejected','withdrawn') then
        raise exception 'A final academic petition decision cannot be reopened'
          using errcode = 'check_violation';
      end if;
      if old.status = 'submitted' and new.status not in ('under_review','needs_information','approved','rejected','withdrawn') then
        raise exception 'Invalid academic petition status transition' using errcode = 'check_violation';
      end if;
      if old.status = 'under_review' and new.status not in ('needs_information','approved','rejected','withdrawn') then
        raise exception 'Invalid academic petition status transition' using errcode = 'check_violation';
      end if;
      if old.status = 'needs_information' and new.status not in ('under_review','approved','rejected','withdrawn') then
        raise exception 'Invalid academic petition status transition' using errcode = 'check_violation';
      end if;
    end if;
    if tg_op = 'UPDATE' then new.updated_at = now(); end if;
    if not exists (select 1 from public.users u where u.id = new.student_id
      and u.tenant_id = new.tenant_id and u.user_type = 'student' and u.status = 'active') then
      raise exception 'Academic petition student must be an active student in the same university'
        using errcode = 'foreign_key_violation';
    end if;
    if new.assigned_to is not null and not exists (select 1 from public.users u where u.id = new.assigned_to
      and u.tenant_id = new.tenant_id and u.user_type = 'staff' and u.status = 'active') then
      raise exception 'Academic petition assignee must be active staff in the same university'
        using errcode = 'foreign_key_violation';
    end if;
  elsif tg_table_name = 'academic_petition_notes' then
    if not exists (select 1 from public.users u where u.id = new.author_id
      and u.tenant_id = new.tenant_id and u.user_type = 'staff' and u.status = 'active') then
      raise exception 'Academic petition note author must be active staff in the same university'
        using errcode = 'foreign_key_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger academic_petitions_tenant_links
before insert or update on public.academic_petitions
for each row execute function private.enforce_academic_petition_tenant_links();

create trigger academic_petition_notes_tenant_links
before insert on public.academic_petition_notes
for each row execute function private.enforce_academic_petition_tenant_links();

create trigger academic_petitions_audit
after insert or update or delete on public.academic_petitions
for each row execute function private.audit_row_change();

create trigger academic_petition_notes_audit
after insert or update or delete on public.academic_petition_notes
for each row execute function private.audit_row_change();

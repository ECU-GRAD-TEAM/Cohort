-- Persist instructor-owned, unpublished teaching preparation drafts.
create table public.teaching_preparation_drafts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  instructor_id uuid not null,
  section_id uuid not null,
  topic text not null check (char_length(btrim(topic)) between 3 and 240),
  duration_minutes integer not null check (duration_minutes between 15 and 180),
  language text not null default 'en' check (language in ('en','ar')),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  status text not null default 'draft' check (status in ('draft','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (section_id, tenant_id) references public.sections(id, tenant_id) on delete cascade,
  foreign key (instructor_id, tenant_id) references public.users(id, tenant_id) on delete cascade,
  unique (id, tenant_id)
);

create index teaching_preparation_drafts_owner_idx
  on public.teaching_preparation_drafts (tenant_id, instructor_id, updated_at desc);

alter table public.teaching_preparation_drafts enable row level security;
grant select, insert, update on public.teaching_preparation_drafts to authenticated;

create policy teaching_preparation_drafts_read_own
on public.teaching_preparation_drafts for select to authenticated
using (tenant_id = (select private.tenant_id()) and instructor_id = (select auth.uid())
  and exists (select 1 from public.section_instructors si where si.section_id = teaching_preparation_drafts.section_id
    and si.tenant_id = teaching_preparation_drafts.tenant_id and si.user_id = (select auth.uid())));

create policy teaching_preparation_drafts_create_own
on public.teaching_preparation_drafts for insert to authenticated
with check (tenant_id = (select private.tenant_id()) and instructor_id = (select auth.uid()) and status = 'draft'
  and exists (select 1 from public.section_instructors si where si.section_id = teaching_preparation_drafts.section_id
    and si.tenant_id = teaching_preparation_drafts.tenant_id and si.user_id = (select auth.uid())));

create policy teaching_preparation_drafts_update_own
on public.teaching_preparation_drafts for update to authenticated
using (tenant_id = (select private.tenant_id()) and instructor_id = (select auth.uid()) and status = 'draft'
  and exists (select 1 from public.section_instructors si where si.section_id = teaching_preparation_drafts.section_id
    and si.tenant_id = teaching_preparation_drafts.tenant_id and si.user_id = (select auth.uid())))
with check (tenant_id = (select private.tenant_id()) and instructor_id = (select auth.uid())
  and exists (select 1 from public.section_instructors si where si.section_id = teaching_preparation_drafts.section_id
    and si.tenant_id = teaching_preparation_drafts.tenant_id and si.user_id = (select auth.uid())));

create function private.guard_teaching_preparation_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'archived' then
      raise exception 'Archived teaching preparation drafts are read-only' using errcode = 'check_violation';
    end if;
    new.updated_at = now();
  end if;
  return new;
end;
$$;

create trigger teaching_preparation_drafts_guard
before update on public.teaching_preparation_drafts
for each row execute function private.guard_teaching_preparation_draft();

create trigger teaching_preparation_drafts_audit
after insert or update or delete on public.teaching_preparation_drafts
for each row execute function private.audit_row_change();

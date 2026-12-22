-- Students are stored with user_type 'non_staff' (the user_type enum has only 'staff' and
-- 'non_staff'). The petition trigger compared user_type with 'student', which is not a value of
-- the enum, so every petition insert or update failed with "invalid input value for enum
-- public.user_type". Same function, with the student check fixed.
create or replace function private.enforce_academic_petition_tenant_links()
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
      and u.tenant_id = new.tenant_id and u.user_type = 'non_staff' and u.status = 'active') then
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

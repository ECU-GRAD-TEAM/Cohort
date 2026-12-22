-- Tells a student when their attendance is marked or corrected by someone else: absent, late or
-- excused marks, and any later change to a record. A student's own on-time check-in needs no
-- notice. Students can turn these off with the "attendance" notification preference.
create or replace function private.notify_student_attendance_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course text;
  v_starts timestamptz;
  v_timezone text;
  v_when text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status = 'present' then
    return new;
  end if;

  select c.code, s.starts_at, t.timezone
  into v_course, v_starts, v_timezone
  from public.attendance_sessions s
  join public.sections sec on sec.id = s.section_id and sec.tenant_id = s.tenant_id
  join public.course_offerings o on o.id = sec.offering_id and o.tenant_id = sec.tenant_id
  join public.courses c on c.id = o.course_id and c.tenant_id = o.tenant_id
  join public.tenants t on t.id = s.tenant_id
  where s.id = new.session_id and s.tenant_id = new.tenant_id;

  v_course := coalesce(v_course, 'your class');
  v_when := case when v_starts is null then 'a recent session'
    else to_char(v_starts at time zone coalesce(nullif(v_timezone, ''), 'UTC'), 'Dy DD Mon YYYY, HH24:MI') end;

  insert into public.notifications (tenant_id, user_id, category, severity, title, body, link, data)
  select new.tenant_id, new.student_id, 'attendance',
    case when new.status = 'absent' then 'warning'::public.severity else 'info'::public.severity end,
    case when tg_op = 'UPDATE' then 'Attendance updated: ' || v_course
      else 'Attendance: ' || v_course || ' (' || new.status::text || ')' end,
    case when tg_op = 'UPDATE'
      then 'Your attendance for ' || v_course || ' on ' || v_when || ' was changed from '
        || old.status::text || ' to ' || new.status::text || '.'
      else 'You were marked ' || new.status::text || ' for ' || v_course || ' on ' || v_when || '.' end,
    '/attendance',
    jsonb_build_object('sessionId', new.session_id, 'status', new.status,
      'previousStatus', case when tg_op = 'UPDATE' then old.status end)
  where coalesce((select (np.ui_preferences->>'attendance')::boolean
    from public.notification_preferences np
    where np.user_id = new.student_id and np.tenant_id = new.tenant_id), true);

  return new;
end;
$$;

drop trigger if exists notify_student_attendance_change on public.attendance_records;
create trigger notify_student_attendance_change
  after insert or update of status on public.attendance_records
  for each row execute function private.notify_student_attendance_change();

revoke all on function private.notify_student_attendance_change() from public, anon, authenticated;

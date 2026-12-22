-- What already depends on a section, for the registrar's section setup. Deleting a section cascades
-- to its meetings, the students assigned to them, attendance sessions, announcements and teaching
-- drafts, and changing its meeting times changes enrolled students' timetables. The registrar may
-- not read most of those rows, so a check made with their own rights would wrongly find nothing.
-- This function runs as its owner and returns only which kinds of record exist, never the records,
-- and only for a section in the caller's own university.
create or replace function private.section_dependents(p_section_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when exists (
      select 1 from public.section_meetings m
      join public.student_meetings sm on sm.meeting_id = m.id and sm.tenant_id = m.tenant_id
      where m.section_id = s.id and m.tenant_id = s.tenant_id) then 'students' end,
    case when exists (select 1 from public.attendance_sessions a
      where a.section_id = s.id and a.tenant_id = s.tenant_id) then 'attendance' end,
    case when exists (select 1 from public.assessments a
      where a.section_id = s.id and a.tenant_id = s.tenant_id) then 'assessments' end,
    case when exists (select 1 from public.announcements a
      where a.section_id = s.id and a.tenant_id = s.tenant_id) then 'announcements' end,
    case when exists (select 1 from public.teaching_preparation_drafts d
      where d.section_id = s.id and d.tenant_id = s.tenant_id) then 'teaching_drafts' end
  ], null)
  from public.sections s
  where s.id = p_section_id and s.tenant_id = private.tenant_id();
$$;

revoke all on function private.section_dependents(uuid) from public, anon;
grant execute on function private.section_dependents(uuid) to authenticated;

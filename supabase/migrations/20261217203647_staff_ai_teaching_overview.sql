-- Instructor-facing AI context. security_invoker ensures underlying RLS remains active.
-- Explicit auth.uid() filtering prevents tenant-wide instructor assignment exposure.
create or replace view public.staff_ai_teaching_overview
with (security_invoker = true)
as
select
  si.user_id as instructor_id,
  si.role::text as instructor_role,
  s.id as section_id,
  s.code as section_code,
  s.kind::text as section_kind,
  s.capacity,
  co.id as offering_id,
  co.status::text as offering_status,
  co.grading_basis,
  co.grading_config_status,
  c.id as course_id,
  c.code as course_code,
  c.title as course_title,
  c.description as course_description,
  c.credit_hours,
  t.id as term_id,
  t.code as term_code,
  t.name as term_name,
  t.starts_on as term_starts_on,
  t.ends_on as term_ends_on,
  count(distinct e.id) as enrollment_record_count
from public.section_instructors si
join public.sections s
  on s.id = si.section_id and s.tenant_id = si.tenant_id
join public.course_offerings co
  on co.id = s.offering_id and co.tenant_id = s.tenant_id
join public.courses c
  on c.id = co.course_id and c.tenant_id = co.tenant_id
left join public.terms t
  on t.id = co.term_id and t.tenant_id = co.tenant_id
left join public.enrollments e
  on e.offering_id = co.id and e.tenant_id = co.tenant_id
where si.user_id = (select auth.uid())
group by
  si.user_id, si.role, s.id, s.code, s.kind, s.capacity,
  co.id, co.status, co.grading_basis, co.grading_config_status,
  c.id, c.code, c.title, c.description, c.credit_hours,
  t.id, t.code, t.name, t.starts_on, t.ends_on;

grant select on public.staff_ai_teaching_overview to authenticated;

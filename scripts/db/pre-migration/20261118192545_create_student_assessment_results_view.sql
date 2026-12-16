-- GradProj's student_courses and student_assessments views were reshaped by hand after
-- 20261115133101 (one row per enrolment, an enrollment_status column, waitlisted rows left out).
-- This migration and the API read that shape, so a fresh build recreates it first. The bodies
-- are GradProj's own definitions (pg_get_viewdef), read on 2026-12-16.
drop view if exists public.student_assessments;
drop view if exists public.student_courses;

create view public.student_courses with (security_invoker = true) as
with attempts as (
  select e_1.id as enrollment_id,
         e_1.tenant_id,
         e_1.student_id,
         e_1.offering_id,
         e_1.status as original_enrollment_status,
         e_1.enrolled_at,
         e_1.status_changed_at,
         coalesce(e_1.course_id, o.course_id) as course_id,
         coalesce(e_1.term_id, o.term_id) as term_id,
         coalesce(e_1.credit_hours_attempted, c_1.credit_hours) as credit_hours,
         e_1.final_percentage,
         e_1.final_grade_letter,
         e_1.final_grade_points,
         e_1.gpa_exclusion_reason,
         row_number() over (
           partition by e_1.tenant_id, e_1.student_id, (coalesce(e_1.course_id, o.course_id))
           order by e_1.enrolled_at, e_1.id
         )::integer as attempt_number
  from public.enrollments e_1
  left join public.course_offerings o on o.id = e_1.offering_id and o.tenant_id = e_1.tenant_id
  left join public.courses c_1 on c_1.id = coalesce(e_1.course_id, o.course_id) and c_1.tenant_id = e_1.tenant_id
  where e_1.status <> 'waitlisted'::public.enrollment_status
)
select e.enrollment_id,
       e.tenant_id,
       e.student_id,
       e.course_id,
       c.code as course_code,
       c.title as course_title,
       e.offering_id,
       case
         when e.original_enrollment_status = any (array['dropped'::public.enrollment_status, 'withdrawn'::public.enrollment_status]) then 'withdrawn'::text
         when e.original_enrollment_status = 'failed'::public.enrollment_status then 'failed'::text
         when e.original_enrollment_status = 'enrolled'::public.enrollment_status then 'enrolled'::text
         else 'completed'::text
       end as enrollment_status,
       e.credit_hours::numeric(8,2) as credit_hours,
       e.term_id,
       t.code as term_code,
       t.name as term_name,
       t.academic_year_id,
       ay.code as academic_year_code,
       ay.name as academic_year_name,
       e.final_percentage::numeric as final_percentage,
       e.final_grade_letter,
       e.final_grade_points::numeric as final_grade_points,
       e.attempt_number,
       e.gpa_exclusion_reason,
       coalesce(e.status_changed_at, e.enrolled_at) as recorded_at
from attempts e
join public.courses c on c.id = e.course_id and c.tenant_id = e.tenant_id
join public.terms t on t.id = e.term_id and t.tenant_id = e.tenant_id
left join public.academic_years ay on ay.id = t.academic_year_id and ay.tenant_id = t.tenant_id;

create view public.student_assessments with (security_invoker = true) as
select g.id as result_id,
       g.tenant_id,
       g.student_id,
       g.enrollment_id,
       sc.attempt_number,
       sc.enrollment_status,
       sc.course_id,
       sc.course_code,
       sc.course_title,
       sc.term_id,
       sc.term_code,
       sc.term_name,
       sc.academic_year_id,
       sc.academic_year_code,
       sc.academic_year_name,
       g.offering_id,
       coalesce(g.component_id, a.component_id) as component_id,
       gc.name as component_name,
       gc.category::text as component_type,
       g.assessment_id,
       a.title as assessment_title,
       g.score::numeric as score,
       g.max_score::numeric as max_score,
       case when g.max_score > 0::numeric then round(g.score / g.max_score * 100::numeric, 2) else null::numeric end as score_percentage,
       gc.weight::numeric as component_weight,
       g.status::text as result_status,
       g.published_at as recorded_at
from public.grade_entries g
join public.student_courses sc on sc.enrollment_id = g.enrollment_id and sc.student_id = g.student_id and sc.tenant_id = g.tenant_id
left join public.assessments a on a.id = g.assessment_id and a.tenant_id = g.tenant_id
join public.grade_components gc on gc.id = coalesce(g.component_id, a.component_id) and gc.tenant_id = g.tenant_id
where g.status = 'published'::public.grade_status
  and not (exists (select 1 from public.grade_entries newer
                   where newer.supersedes_id = g.id and newer.status = 'published'::public.grade_status));

revoke all on public.student_courses from anon, public;
revoke all on public.student_assessments from anon, public;
grant select on public.student_courses to authenticated;
grant select on public.student_assessments to authenticated;

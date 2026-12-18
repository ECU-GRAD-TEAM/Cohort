-- Instructor-scoped read models for the teaching staff workspace.
-- security_invoker preserves caller table grants and RLS policies.
create or replace view public.staff_course_overview
with (security_invoker = true) as
select * from public.staff_ai_teaching_overview;

create or replace view public.staff_student_roster
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       co.id as offering_id, c.code as course_code, c.title as course_title,
       e.id as enrollment_id, e.student_id, up.display_name as student_name,
       u.institutional_id, e.status as enrollment_status, e.enrolled_at
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.course_offerings co on co.id=s.offering_id and co.tenant_id=s.tenant_id
join public.courses c on c.id=co.course_id and c.tenant_id=co.tenant_id
join public.enrollments e on e.offering_id=co.id and e.tenant_id=co.tenant_id
left join public.user_profiles up on up.user_id=e.student_id and up.tenant_id=e.tenant_id
left join public.users u on u.id=e.student_id and u.tenant_id=e.tenant_id
where si.user_id=(select auth.uid());

create or replace view public.staff_assessments
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       a.id as assessment_id, a.offering_id, a.kind, a.delivery, a.title,
       a.instructions, a.opens_at, a.due_at, a.closes_at, a.time_limit_minutes,
       a.max_attempts, a.max_score, a.status, a.grades_released_at, a.created_at
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.assessments a on a.offering_id=s.offering_id and a.tenant_id=s.tenant_id
 and (a.section_id is null or a.section_id=s.id)
where si.user_id=(select auth.uid());

create or replace view public.staff_submissions
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       sub.id as submission_id, sub.assessment_id, sub.offering_id, sub.student_id,
       sub.attempt_no, sub.status, sub.started_at, sub.deadline_at, sub.submitted_at,
       sub.is_late, sub.late_minutes, sub.late_penalty_amount
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.submissions sub on sub.offering_id=s.offering_id and sub.tenant_id=s.tenant_id
where si.user_id=(select auth.uid());

create or replace view public.staff_gradebook
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       ge.id as grade_entry_id, ge.enrollment_id, ge.student_id, ge.offering_id,
       ge.assessment_id, ge.component_id, ge.score, ge.max_score, ge.status,
       ge.feedback, ge.published_at, ge.created_at
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.grade_entries ge on ge.offering_id=s.offering_id and ge.tenant_id=s.tenant_id
where si.user_id=(select auth.uid());

create or replace view public.staff_attendance
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       ats.id as attendance_session_id, ats.starts_at, ats.ends_at,
       ar.id as attendance_record_id, ar.student_id, ar.status as attendance_status,
       ar.method, ar.confirmation, ar.checked_in_at, ar.confirmed_at
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.attendance_sessions ats on ats.section_id=s.id and ats.tenant_id=s.tenant_id
left join public.attendance_records ar on ar.session_id=ats.id and ar.tenant_id=ats.tenant_id
where si.user_id=(select auth.uid());

create or replace view public.staff_course_materials
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       m.id as material_id, m.offering_id, m.title, m.description, m.kind,
       m.origin, m.is_published, m.release_at, m.ai_indexable, m.created_at, m.updated_at
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.materials m on m.offering_id=s.offering_id and m.tenant_id=s.tenant_id
where si.user_id=(select auth.uid());

create or replace view public.staff_grade_reviews
with (security_invoker = true) as
select si.user_id as instructor_id, s.id as section_id, s.code as section_code,
       gr.id as grade_review_id, gr.grade_entry_id, gr.student_id, gr.offering_id,
       gr.reason, gr.status, gr.reviewer_id, gr.resolution, gr.created_at, gr.resolved_at
from public.section_instructors si
join public.sections s on s.id=si.section_id and s.tenant_id=si.tenant_id
join public.grade_reviews gr on gr.offering_id=s.offering_id and gr.tenant_id=s.tenant_id
where si.user_id=(select auth.uid());

create or replace view public.staff_office_hours
with (security_invoker = true) as
select oh.staff_id as instructor_id, oh.id as office_hour_id, oh.weekday,
       oh.starts_at, oh.ends_at, oh.mode, oh.location, oh.slot_minutes,
       oh.valid_from, oh.valid_until
from public.office_hours oh where oh.staff_id=(select auth.uid());

create or replace view public.staff_appointments
with (security_invoker = true) as
select ap.staff_id as instructor_id, ap.id as appointment_id, ap.requester_id,
       requester_profile.display_name as requester_name, ap.starts_at, ap.ends_at,
       ap.status, ap.mode, ap.topic, ap.location, ap.created_at
from public.appointments ap
left join public.user_profiles requester_profile
 on requester_profile.user_id=ap.requester_id and requester_profile.tenant_id=ap.tenant_id
where ap.staff_id=(select auth.uid());

grant select on public.staff_course_overview, public.staff_student_roster,
 public.staff_assessments, public.staff_submissions, public.staff_gradebook,
 public.staff_attendance, public.staff_course_materials, public.staff_grade_reviews,
 public.staff_office_hours, public.staff_appointments to authenticated;

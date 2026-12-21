-- Expose only the fields required for scoped draft-grade approval.
create or replace function private.assessment_draft_grades(p_assessment uuid)
returns table (
  grade_id uuid,
  student_name text,
  student_reference text,
  score numeric,
  max_score numeric,
  feedback text,
  source text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select ge.id as grade_id,
    coalesce(nullif(up.display_name, ''), 'Student') as student_name,
    u.institutional_id as student_reference,
    ge.score, ge.max_score, ge.feedback, ge.source::text as source, ge.created_at
  from public.assessments a
  join public.grade_entries ge on ge.assessment_id = a.id and ge.tenant_id = a.tenant_id
  left join public.user_profiles up on up.user_id = ge.student_id and up.tenant_id = ge.tenant_id
  join public.users u on u.id = ge.student_id and u.tenant_id = ge.tenant_id
  where a.id = p_assessment
    and a.tenant_id = private.tenant_id()
    and private.has_permission_for_offering('grades.manage', a.offering_id)
    and ge.status = 'draft'
  order by coalesce(nullif(up.display_name, ''), 'Student'), ge.created_at
  limit 1000
$$;

revoke all on function private.assessment_draft_grades(uuid) from public, anon;
grant execute on function private.assessment_draft_grades(uuid) to authenticated;

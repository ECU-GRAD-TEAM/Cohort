-- Give assigned instructors a narrowly scoped path to create provisional AI grading suggestions.
-- The database rechecks the submission, tenant, offering, model purpose and pending-review state.
insert into public.model_versions
  (tenant_id, provider, model_name, version, purpose, data_region, is_high_risk, model_card, status)
select t.id, 'google', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'grading', t.data_region, true,
       jsonb_build_object(
         'purpose', 'Provisional rubric-based assessment grading recommendations.',
         'intended_users', jsonb_build_array('assigned instructors'),
         'human_oversight', 'Every recommendation requires instructor review; no automatic grade publication.',
         'limitations', jsonb_build_array('Model output may be inaccurate; verify scores and cited answer evidence.')
       ), 'active'
from public.tenants t
where not exists (
  select 1 from public.model_versions mv
  where mv.tenant_id = t.id and mv.provider = 'google'
    and mv.model_name = 'gemini-3.5-flash-lite' and mv.version = 'gemini-3.5-flash-lite'
    and mv.purpose = 'grading'
);

create policy "assigned teachers create pending AI grade suggestions"
on public.ai_grade_suggestions
for insert to authenticated
with check (
  tenant_id = (select private.tenant_id())
  and private.teaches_offering(offering_id)
  and status = 'pending_review'
  and reviewed_by is null
  and reviewed_at is null
  and exists (
    select 1
    from public.submission_answers sa
    join public.submissions s on s.id = sa.submission_id and s.tenant_id = sa.tenant_id
    join public.assessments a on a.id = s.assessment_id and a.tenant_id = s.tenant_id
    where sa.id = ai_grade_suggestions.submission_answer_id
      and sa.tenant_id = ai_grade_suggestions.tenant_id
      and s.offering_id = ai_grade_suggestions.offering_id
      and a.offering_id = ai_grade_suggestions.offering_id
      and s.status = 'submitted'
  )
  and exists (
    select 1 from public.model_versions mv
    where mv.id = ai_grade_suggestions.model_version_id
      and mv.tenant_id = ai_grade_suggestions.tenant_id
      and mv.purpose = 'grading'
      and mv.status = 'active'
  )
);

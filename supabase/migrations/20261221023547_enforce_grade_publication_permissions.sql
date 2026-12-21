-- Keep teacher grade entry work in draft until a scoped grade manager releases it.

drop policy if exists "teachers add grades for their offerings" on public.grade_entries;
create policy "teachers add draft grades for their offerings" on public.grade_entries
  for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and status = 'draft'
    and private.teaches_offering(offering_id)
    and exists (
      select 1 from public.enrollments e
      where e.id = grade_entries.enrollment_id
        and e.student_id = grade_entries.student_id
        and e.offering_id = grade_entries.offering_id
    )
  );

drop policy if exists "teachers edit draft grades for their offerings" on public.grade_entries;
create policy "teachers edit draft grades for their offerings" on public.grade_entries
  for update to authenticated
  using (tenant_id = (select private.tenant_id()) and status = 'draft' and private.teaches_offering(offering_id))
  with check (tenant_id = (select private.tenant_id()) and status = 'draft' and private.teaches_offering(offering_id));

create policy "grade managers publish draft grades for their offerings" on public.grade_entries
  for update to authenticated
  using (tenant_id = (select private.tenant_id()) and status = 'draft' and private.has_permission_for_offering('grades.manage', offering_id))
  with check (tenant_id = (select private.tenant_id()) and status = 'published' and private.has_permission_for_offering('grades.manage', offering_id));

drop policy if exists "teachers delete draft grades for their offerings" on public.grade_entries;
create policy "teachers delete draft grades for their offerings" on public.grade_entries
  for delete to authenticated
  using (tenant_id = (select private.tenant_id()) and status = 'draft' and private.teaches_offering(offering_id));

-- Publishing is a separate approval step: the grade manager may change only the status.
create or replace function private.guard_grade_publication()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'draft' and new.status = 'published' then
    if not private.has_permission_for_offering('grades.manage', old.offering_id) then
      raise exception 'Only a scoped grade manager may publish grades' using errcode = 'insufficient_privilege';
    end if;
    if (to_jsonb(new) - 'status' - 'published_at' - 'published_by')
       is distinct from (to_jsonb(old) - 'status' - 'published_at' - 'published_by') then
      raise exception 'Publishing a grade cannot change its reviewed contents' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger grade_entries_publication_guard
before update on public.grade_entries
for each row execute function private.guard_grade_publication();

-- Grade managers can see assessment metadata and release results, but not edit teaching content.
create policy "grade managers read assessment release metadata" on public.assessments
  for select to authenticated
  using (tenant_id = (select private.tenant_id()) and private.has_permission_for_offering('grades.manage', offering_id));

create policy "grade managers release assessment grades" on public.assessments
  for update to authenticated
  using (tenant_id = (select private.tenant_id()) and private.has_permission_for_offering('grades.manage', offering_id))
  with check (tenant_id = (select private.tenant_id()) and private.has_permission_for_offering('grades.manage', offering_id));

-- A manager who does not teach the offering may update only the grade-release timestamp.
create or replace function private.guard_assessment_grade_release()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.grades_released_at is distinct from old.grades_released_at
     and not private.has_permission_for_offering('grades.manage', old.offering_id) then
    raise exception 'Only a scoped grade manager may release assessment grades' using errcode = 'insufficient_privilege';
  end if;
  if not private.teaches_offering(old.offering_id) then
    if not private.has_permission_for_offering('grades.manage', old.offering_id)
       or (to_jsonb(new) - 'grades_released_at' - 'updated_at')
          is distinct from (to_jsonb(old) - 'grades_released_at' - 'updated_at') then
      raise exception 'Grade managers may change only the assessment grade-release timestamp' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;

create trigger assessments_grade_release_guard
before update on public.assessments
for each row execute function private.guard_assessment_grade_release();

-- The API needs only a yes/no readiness check; do not expose submission rows to grade managers.
create or replace function private.assessment_has_ungraded_submissions(p_assessment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.assessments a
    where a.id = p_assessment
      and a.tenant_id = private.tenant_id()
      and private.has_permission_for_offering('grades.manage', a.offering_id)
      and (
        exists (select 1 from public.submissions s where s.assessment_id = a.id and s.tenant_id = a.tenant_id and s.status = 'submitted')
        or exists (
          select 1 from public.submissions s
          where s.assessment_id = a.id and s.tenant_id = a.tenant_id and s.status = 'graded'
            and not exists (select 1 from public.grade_entries g where g.assessment_id = a.id
              and g.student_id = s.student_id and g.tenant_id = a.tenant_id and g.status in ('draft', 'published'))
        )
      )
  )
$$;
revoke all on function private.assessment_has_ungraded_submissions(uuid) from public, anon;
grant execute on function private.assessment_has_ungraded_submissions(uuid) to authenticated;


-- Assessment content and question keys become immutable once an assessment is published.
drop policy if exists "teachers write assessments" on public.assessments;
create policy "teachers create assessments" on public.assessments
  for insert to authenticated
  with check (tenant_id = (select private.tenant_id()) and status = 'draft' and private.teaches_offering(offering_id));
create policy "teachers update assessments" on public.assessments
  for update to authenticated
  using (tenant_id = (select private.tenant_id()) and private.teaches_offering(offering_id))
  with check (tenant_id = (select private.tenant_id()) and private.teaches_offering(offering_id));
create policy "teachers delete draft assessments" on public.assessments
  for delete to authenticated
  using (tenant_id = (select private.tenant_id()) and status = 'draft' and private.teaches_offering(offering_id)
    and not exists (select 1 from public.submissions s where s.assessment_id = assessments.id and s.tenant_id = assessments.tenant_id));

create or replace function private.guard_assessment_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_question_count integer;
  v_question_points numeric;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' or exists (select 1 from public.submissions s where s.assessment_id = old.id and s.tenant_id = old.tenant_id) then
      raise exception 'Only unused draft assessments may be deleted' using errcode = 'insufficient_privilege';
    end if;
    return old;
  end if;

  if new.status is distinct from old.status then
    if (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
      raise exception 'Change assessment content separately from lifecycle transitions' using errcode = 'check_violation';
    end if;
    if old.status = 'draft' and new.status = 'published' then
      select count(*)::int, coalesce(sum(aq.points), 0) into v_question_count, v_question_points
      from public.assessment_questions aq where aq.assessment_id = old.id and aq.tenant_id = old.tenant_id;
      if v_question_count < 1 or coalesce(new.max_score, v_question_points) <= 0
         or (new.max_score is not null and v_question_points > new.max_score) then
        raise exception 'A published assessment needs questions within its maximum score' using errcode = 'check_violation';
      end if;
    elsif old.status = 'published' and new.status = 'closed' then
      null;
    elsif old.status = 'closed' and new.status = 'published' then
      if old.grades_released_at is not null then
        raise exception 'An assessment cannot be reopened after grade release' using errcode = 'check_violation';
      end if;
    else
      raise exception 'Invalid assessment lifecycle transition' using errcode = 'check_violation';
    end if;
  end if;

  if old.status <> 'draft'
     and (to_jsonb(new) - 'status' - 'grades_released_at' - 'model_answers_release_at' - 'updated_at')
         is distinct from (to_jsonb(old) - 'status' - 'grades_released_at' - 'model_answers_release_at' - 'updated_at') then
    raise exception 'Published assessment content is immutable' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger assessments_lifecycle_guard
before update or delete on public.assessments
for each row execute function private.guard_assessment_lifecycle();

drop policy if exists "teachers write assessment items" on public.assessment_questions;
create policy "teachers write draft assessment items" on public.assessment_questions
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and exists (
    select 1 from public.assessments a where a.id = assessment_questions.assessment_id
      and a.tenant_id = assessment_questions.tenant_id and a.status = 'draft' and private.teaches_offering(a.offering_id)
  ))
  with check (tenant_id = (select private.tenant_id()) and exists (
    select 1 from public.assessments a where a.id = assessment_questions.assessment_id
      and a.tenant_id = assessment_questions.tenant_id and a.status = 'draft' and private.teaches_offering(a.offering_id)
  ));

drop policy if exists "teachers write questions" on public.questions;
create policy "teachers write unused questions" on public.questions
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and private.teaches_course(course_id)
    and not exists (
      select 1 from public.assessment_questions aq
      join public.assessments a on a.id = aq.assessment_id and a.tenant_id = aq.tenant_id
      where aq.question_id = questions.id and aq.tenant_id = questions.tenant_id and a.status <> 'draft'
    ))
  with check (tenant_id = (select private.tenant_id()) and private.teaches_course(course_id)
    and not exists (
      select 1 from public.assessment_questions aq
      join public.assessments a on a.id = aq.assessment_id and a.tenant_id = aq.tenant_id
      where aq.question_id = questions.id and aq.tenant_id = questions.tenant_id and a.status <> 'draft'
    ));

drop policy if exists "teachers write answer keys" on public.question_answer_keys;
create policy "teachers write unused question answer keys" on public.question_answer_keys
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and exists (
    select 1 from public.questions q where q.id = question_answer_keys.question_id
      and q.tenant_id = question_answer_keys.tenant_id and private.teaches_course(q.course_id)
      and not exists (
        select 1 from public.assessment_questions aq
        join public.assessments a on a.id = aq.assessment_id and a.tenant_id = aq.tenant_id
        where aq.question_id = q.id and aq.tenant_id = q.tenant_id and a.status <> 'draft'
      )
  ))
  with check (tenant_id = (select private.tenant_id()) and exists (
    select 1 from public.questions q where q.id = question_answer_keys.question_id
      and q.tenant_id = question_answer_keys.tenant_id and private.teaches_course(q.course_id)
      and not exists (
        select 1 from public.assessment_questions aq
        join public.assessments a on a.id = aq.assessment_id and a.tenant_id = aq.tenant_id
        where aq.question_id = q.id and aq.tenant_id = q.tenant_id and a.status <> 'draft'
      )
  ));

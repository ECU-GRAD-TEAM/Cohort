create or replace function private.validate_student_practice_quiz_attempt()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $$
declare
  v_questions jsonb;
  v_question jsonb;
  v_answer jsonb;
  v_computed_score integer := 0;
  v_selected integer;
begin
  select q.questions into v_questions
  from public.student_practice_quizzes q
  where q.id = new.quiz_id and q.tenant_id = new.tenant_id and q.student_id = new.student_id;

  if v_questions is null then
    raise exception 'Practice quiz is not accessible to this student';
  end if;
  if jsonb_typeof(new.answers) <> 'array'
     or jsonb_array_length(new.answers) <> jsonb_array_length(v_questions) then
    raise exception 'Every quiz question must have exactly one submitted answer';
  end if;

  for v_question in select value from jsonb_array_elements(v_questions)
  loop
    select value into v_answer
    from jsonb_array_elements(new.answers)
    where value->>'question_id' = v_question->>'id';

    if v_answer is null or coalesce(v_answer->>'selected_index', '') !~ '^[0-3]$' then
      raise exception 'A submitted answer is missing or invalid';
    end if;
    v_selected := (v_answer->>'selected_index')::integer;
    if v_selected = (v_question->>'correct_index')::integer then
      v_computed_score := v_computed_score + 1;
    end if;
  end loop;

  if new.total_questions <> jsonb_array_length(v_questions)
     or new.score <> v_computed_score then
    raise exception 'Attempt score does not match the stored answer key';
  end if;
  return new;
end;
$$;

create trigger validate_student_practice_quiz_attempt
before insert on public.student_practice_quiz_attempts
for each row execute function private.validate_student_practice_quiz_attempt();

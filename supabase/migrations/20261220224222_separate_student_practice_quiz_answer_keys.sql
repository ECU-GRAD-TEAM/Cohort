-- Keep quiz answer keys outside the exposed public schema.
create table private.student_practice_quiz_keys (
  quiz_id uuid primary key,
  tenant_id uuid not null,
  student_id uuid not null,
  answer_key jsonb not null check (jsonb_typeof(answer_key) = 'array' and jsonb_array_length(answer_key) between 5 and 20),
  created_at timestamptz not null default now(),
  foreign key (quiz_id, tenant_id) references public.student_practice_quizzes (id, tenant_id) on delete cascade,
  foreign key (student_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);
create index student_practice_quiz_keys_student_tenant_fk_idx
  on private.student_practice_quiz_keys (student_id, tenant_id);
alter table private.student_practice_quiz_keys enable row level security;
create policy "students read own private practice quiz keys"
  on private.student_practice_quiz_keys for select to authenticated
  using (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));
create policy "students create own private practice quiz keys"
  on private.student_practice_quiz_keys for insert to authenticated
  with check (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));
grant select, insert on private.student_practice_quiz_keys to authenticated;

-- Preserve any quizzes created before the answer-key split.
insert into private.student_practice_quiz_keys (quiz_id,tenant_id,student_id,answer_key)
select q.id,q.tenant_id,q.student_id,
  (select jsonb_agg(jsonb_build_object(
    'id',item.value->>'id',
    'correct_index',(item.value->>'correct_index')::integer,
    'explanation',item.value->>'explanation'
  ) order by item.ordinality)
   from jsonb_array_elements(q.questions) with ordinality as item(value,ordinality))
from public.student_practice_quizzes q
where not exists (select 1 from private.student_practice_quiz_keys k where k.quiz_id=q.id);

update public.student_practice_quizzes q
set questions = (
  select jsonb_agg(item.value - 'correct_index' - 'explanation' order by item.ordinality)
  from jsonb_array_elements(q.questions) with ordinality as item(value,ordinality)
)
where exists (
  select 1 from jsonb_array_elements(q.questions) item(value)
  where item.value ? 'correct_index' or item.value ? 'explanation'
);

create or replace function private.validate_student_practice_quiz_attempt()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $$
declare
  v_questions jsonb;
  v_answer_key jsonb;
  v_question jsonb;
  v_key jsonb;
  v_answer jsonb;
  v_computed_score integer := 0;
  v_selected integer;
begin
  select q.questions into v_questions
  from public.student_practice_quizzes q
  where q.id = new.quiz_id and q.tenant_id = new.tenant_id and q.student_id = new.student_id;

  select k.answer_key into v_answer_key
  from private.student_practice_quiz_keys k
  where k.quiz_id = new.quiz_id and k.tenant_id = new.tenant_id and k.student_id = new.student_id;

  if v_questions is null or v_answer_key is null then
    raise exception 'Practice quiz is not accessible to this student';
  end if;
  if jsonb_typeof(new.answers) <> 'array'
     or jsonb_array_length(new.answers) <> jsonb_array_length(v_questions)
     or jsonb_array_length(v_answer_key) <> jsonb_array_length(v_questions) then
    raise exception 'Every quiz question must have exactly one submitted answer';
  end if;

  for v_question in select value from jsonb_array_elements(v_questions)
  loop
    select value into v_key
    from jsonb_array_elements(v_answer_key)
    where value->>'id' = v_question->>'id';

    select value into v_answer
    from jsonb_array_elements(new.answers)
    where value->>'question_id' = v_question->>'id';

    if v_key is null or v_answer is null
       or coalesce(v_answer->>'selected_index', '') !~ '^[0-3]$' then
      raise exception 'A submitted answer is missing or invalid';
    end if;
    v_selected := (v_answer->>'selected_index')::integer;
    if v_selected = (v_key->>'correct_index')::integer then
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

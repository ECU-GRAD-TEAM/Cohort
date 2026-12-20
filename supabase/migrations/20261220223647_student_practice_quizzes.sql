-- Student-owned, tenant-isolated practice quizzes and immutable attempt history.
create table public.student_practice_quizzes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 160),
  source_label text not null default 'Student-provided notes' check (length(source_label) between 1 and 160),
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 5 and 20),
  created_at timestamptz not null default now(),
  unique (id, tenant_id),
  foreign key (student_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);
create index student_practice_quizzes_owner_idx
  on public.student_practice_quizzes (tenant_id, student_id, created_at desc);

create table public.student_practice_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  quiz_id uuid not null,
  student_id uuid not null,
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  score integer not null check (score >= 0),
  total_questions integer not null check (total_questions between 5 and 20 and score <= total_questions),
  completed_at timestamptz not null default now(),
  foreign key (quiz_id, tenant_id) references public.student_practice_quizzes (id, tenant_id) on delete cascade,
  foreign key (student_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);
create index student_practice_quiz_attempts_owner_idx
  on public.student_practice_quiz_attempts (tenant_id, student_id, completed_at desc);
create index student_practice_quiz_attempts_quiz_fk_idx
  on public.student_practice_quiz_attempts (quiz_id, tenant_id);

alter table public.student_practice_quizzes enable row level security;
alter table public.student_practice_quiz_attempts enable row level security;

create policy "students read own practice quizzes"
  on public.student_practice_quizzes for select to authenticated
  using (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));
create policy "students create own practice quizzes"
  on public.student_practice_quizzes for insert to authenticated
  with check (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));
create policy "students delete own practice quizzes"
  on public.student_practice_quizzes for delete to authenticated
  using (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));

create policy "students read own quiz attempts"
  on public.student_practice_quiz_attempts for select to authenticated
  using (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));
create policy "students create own quiz attempts"
  on public.student_practice_quiz_attempts for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id()) and student_id = (select auth.uid())
    and exists (
      select 1 from public.student_practice_quizzes q
      where q.id = student_practice_quiz_attempts.quiz_id
        and q.tenant_id = student_practice_quiz_attempts.tenant_id
        and q.student_id = (select auth.uid())
    )
  );

grant select, insert, delete on public.student_practice_quizzes to authenticated;
grant select, insert on public.student_practice_quiz_attempts to authenticated;

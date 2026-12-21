create index student_practice_quizzes_student_tenant_fk_idx
  on public.student_practice_quizzes (student_id, tenant_id);
create index student_practice_quiz_attempts_student_tenant_fk_idx
  on public.student_practice_quiz_attempts (student_id, tenant_id);

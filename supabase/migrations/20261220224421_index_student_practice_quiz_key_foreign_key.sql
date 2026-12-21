create index student_practice_quiz_keys_quiz_tenant_fk_idx
  on private.student_practice_quiz_keys (quiz_id, tenant_id);

-- Restrict student document updates to review fields and index tenant-scoped user references.
revoke update, delete on public.career_document_submissions from authenticated;
grant update (status, reviewed_by, reviewed_at, rejection_reason)
  on public.career_document_submissions to authenticated;
create index career_document_submissions_student_tenant_fk_idx
  on public.career_document_submissions (student_id, tenant_id);
create index career_document_submissions_reviewer_tenant_fk_idx
  on public.career_document_submissions (reviewed_by, tenant_id)
  where reviewed_by is not null;

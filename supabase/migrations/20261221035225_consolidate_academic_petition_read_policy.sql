-- Combine the student-owner and academic-manager read predicates into one permissive policy.
drop policy if exists academic_petitions_student_read_own on public.academic_petitions;
drop policy if exists academic_petitions_manager_read on public.academic_petitions;

create policy academic_petitions_read_own_or_manager
on public.academic_petitions for select to authenticated
using (tenant_id = (select private.tenant_id())
  and (student_id = (select auth.uid()) or (select private.has_permission('academic.manage'))));

-- Cover every composite foreign key and consolidate the two application UPDATE policies.
create index if not exists internship_applications_opportunity_tenant_fk_idx
  on public.internship_applications (opportunity_id, tenant_id);
create index if not exists internship_applications_reviewed_by_tenant_fk_idx
  on public.internship_applications (reviewed_by, tenant_id);
create index if not exists internship_applications_student_tenant_fk_idx
  on public.internship_applications (student_id, tenant_id);
create index if not exists internship_opportunities_created_by_tenant_fk_idx
  on public.internship_opportunities (created_by, tenant_id);

drop policy "students withdraw own internship applications" on public.internship_applications;
drop policy "career managers review internship applications" on public.internship_applications;

create policy "students withdraw or career managers review applications"
  on public.internship_applications for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (
      (select private.has_permission('careers.manage'))
      or (
        student_id = (select auth.uid())
        and status in ('submitted', 'under_review')
      )
    )
  )
  with check (
    tenant_id = (select private.tenant_id())
    and (
      (
        (select private.has_permission('careers.manage'))
        and reviewed_by = (select auth.uid())
        and reviewed_at is not null
        and status in ('under_review', 'shortlisted', 'rejected')
      )
      or (
        student_id = (select auth.uid())
        and status = 'withdrawn'
        and reviewed_by is null
        and reviewed_at is null
      )
    )
  );

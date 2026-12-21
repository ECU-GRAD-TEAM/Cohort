drop policy "students manage own flashcard decks" on public.student_flashcard_decks;
create policy "students manage own flashcard decks"
  on public.student_flashcard_decks for all to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and student_id = (select auth.uid())
    and exists (
      select 1 from public.users u
      where u.id = (select auth.uid())
        and u.tenant_id = student_flashcard_decks.tenant_id
        and u.user_type = 'non_staff'
    )
  )
  with check (
    tenant_id = (select private.tenant_id())
    and student_id = (select auth.uid())
    and exists (
      select 1 from public.users u
      where u.id = (select auth.uid())
        and u.tenant_id = student_flashcard_decks.tenant_id
        and u.user_type = 'non_staff'
    )
  );

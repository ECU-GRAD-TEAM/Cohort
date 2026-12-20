-- Index the composite foreign keys in their declared column order.
create index student_flashcard_decks_student_tenant_fk_idx
  on public.student_flashcard_decks (student_id, tenant_id);
create index student_flashcards_deck_tenant_fk_idx
  on public.student_flashcards (deck_id, tenant_id);

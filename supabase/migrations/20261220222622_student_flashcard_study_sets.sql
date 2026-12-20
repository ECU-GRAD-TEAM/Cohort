-- Persistent, tenant-scoped student flashcard decks and spaced review state.
create table public.student_flashcard_decks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  source_label text not null default 'Student notes' check (length(source_label) between 1 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id),
  foreign key (student_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);
create index student_flashcard_decks_owner_idx
  on public.student_flashcard_decks (tenant_id, student_id, updated_at desc);

create table public.student_flashcards (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  deck_id uuid not null,
  front text not null check (length(btrim(front)) between 1 and 1200),
  back text not null check (length(btrim(back)) between 1 and 2400),
  position integer not null check (position between 0 and 99),
  review_state text not null default 'new' check (review_state in ('new','learning','known')),
  review_count integer not null default 0 check (review_count >= 0),
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (deck_id, position),
  foreign key (deck_id, tenant_id) references public.student_flashcard_decks (id, tenant_id) on delete cascade
);
create index student_flashcards_deck_order_idx
  on public.student_flashcards (tenant_id, deck_id, position);

alter table public.student_flashcard_decks enable row level security;
alter table public.student_flashcards enable row level security;

create policy "students manage own flashcard decks"
  on public.student_flashcard_decks for all to authenticated
  using (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()))
  with check (tenant_id = (select private.tenant_id()) and student_id = (select auth.uid()));

create policy "students manage cards in own decks"
  on public.student_flashcards for all to authenticated
  using (tenant_id = (select private.tenant_id()) and exists (
    select 1 from public.student_flashcard_decks d
    where d.id = student_flashcards.deck_id and d.tenant_id = student_flashcards.tenant_id
      and d.student_id = (select auth.uid())
  ))
  with check (tenant_id = (select private.tenant_id()) and exists (
    select 1 from public.student_flashcard_decks d
    where d.id = student_flashcards.deck_id and d.tenant_id = student_flashcards.tenant_id
      and d.student_id = (select auth.uid())
  ));

grant select, insert, update, delete on public.student_flashcard_decks to authenticated;
grant select, insert, update, delete on public.student_flashcards to authenticated;

create trigger student_flashcard_decks_touch before update on public.student_flashcard_decks
  for each row execute function private.touch_updated_at();

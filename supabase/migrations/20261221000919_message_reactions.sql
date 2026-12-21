-- Reactions are scoped to a visible message and a member of its channel.
create table public.message_reactions (
  tenant_id uuid not null,
  message_id uuid not null,
  user_id uuid not null,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🎉', '😮', '🙏')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji),
  foreign key (message_id, tenant_id) references public.messages (id, tenant_id) on delete cascade,
  foreign key (user_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);

create index message_reactions_tenant_message_idx
  on public.message_reactions (tenant_id, message_id);

alter table public.message_reactions enable row level security;

create policy "channel members read visible message reactions"
  on public.message_reactions for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and private.is_channel_member((
      select m.channel_id from public.messages m
      where m.id = message_reactions.message_id and m.tenant_id = message_reactions.tenant_id
        and m.deleted_at is null and not m.is_hidden
    ))
  );

create policy "channel members react to visible messages"
  on public.message_reactions for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.messages m
      join public.channels c on c.id = m.channel_id and c.tenant_id = m.tenant_id
      where m.id = message_reactions.message_id and m.tenant_id = message_reactions.tenant_id
        and m.deleted_at is null and not m.is_hidden and c.archived_at is null
        and private.is_channel_member(m.channel_id)
    )
  );

create policy "members remove their own message reactions"
  on public.message_reactions for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and user_id = (select auth.uid())
    and private.is_channel_member((
      select m.channel_id from public.messages m
      where m.id = message_reactions.message_id and m.tenant_id = message_reactions.tenant_id
    ))
  );

grant select, insert, delete on public.message_reactions to authenticated;

-- A reply must target a visible message in the same channel.
create function private.guard_message_reply()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.reply_to_id is not null and not exists (
    select 1 from public.messages parent
    where parent.id = new.reply_to_id
      and parent.tenant_id = new.tenant_id
      and parent.channel_id = new.channel_id
      and parent.deleted_at is null
      and not parent.is_hidden
  ) then
    raise exception 'Reply target must be a visible message in the same channel'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger messages_reply_guard
  before insert on public.messages
  for each row execute function private.guard_message_reply();

revoke execute on function private.guard_message_reply() from public, anon, authenticated;

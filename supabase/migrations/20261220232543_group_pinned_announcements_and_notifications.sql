-- Group channels can feature one moderator-selected pinned announcement.
-- Group messages and newly pinned announcements create in-app notifications for
-- current, unmuted members only. Direct and course conversations are unchanged.

alter table public.channels
  add column pinned_message_id uuid;

alter table public.channels
  add constraint channels_pinned_message_tenant_fk
  foreign key (pinned_message_id, tenant_id)
  references public.messages (id, tenant_id)
  on delete set null (pinned_message_id);

create function private.set_group_pinned_message(p_channel uuid, p_message uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_previous uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;

  select c.tenant_id, c.pinned_message_id
    into v_tenant, v_previous
  from public.channels c
  join public.channel_members cm
    on cm.channel_id = c.id
   and cm.tenant_id = c.tenant_id
   and cm.user_id = auth.uid()
  where c.id = p_channel
    and c.kind = 'group'
    and c.archived_at is null
    and cm.role in ('owner', 'moderator');

  if not found then
    raise exception 'Only group owners and moderators can manage pinned announcements'
      using errcode = 'insufficient_privilege';
  end if;

  if p_message is not null and not exists (
    select 1
    from public.messages m
    where m.id = p_message
      and m.channel_id = p_channel
      and m.tenant_id = v_tenant
      and m.deleted_at is null
      and not m.is_hidden
  ) then
    raise exception 'The announcement must be a visible message in this group'
      using errcode = 'check_violation';
  end if;

  update public.channels
  set pinned_message_id = p_message
  where id = p_channel
    and tenant_id = v_tenant;

  if p_message is not null and p_message is distinct from v_previous then
    insert into public.notifications (
      tenant_id, user_id, category, severity, title, body, link, data
    )
    select
      v_tenant,
      cm.user_id,
      'group_announcement',
      'info'::public.severity,
      'Pinned group announcement',
      left(m.body, 180),
      '/messages',
      jsonb_build_object(
        'channelId', p_channel,
        'messageId', p_message,
        'event', 'pinned_announcement'
      )
    from public.channel_members cm
    join public.messages m
      on m.id = p_message
     and m.channel_id = cm.channel_id
     and m.tenant_id = cm.tenant_id
    where cm.channel_id = p_channel
      and cm.tenant_id = v_tenant
      and cm.user_id <> auth.uid()
      and (cm.notifications_muted_until is null or cm.notifications_muted_until <= now());
  end if;

  return p_message;
end;
$$;

revoke all on function private.set_group_pinned_message(uuid, uuid) from public, anon;
grant execute on function private.set_group_pinned_message(uuid, uuid) to authenticated;

create function private.notify_group_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (
    tenant_id, user_id, category, severity, title, body, link, data
  )
  select
    new.tenant_id,
    cm.user_id,
    'group_message',
    'info'::public.severity,
    coalesce(c.name, 'Group message'),
    left(new.body, 180),
    '/messages',
    jsonb_build_object(
      'channelId', new.channel_id,
      'messageId', new.id,
      'event', 'new_group_message'
    )
  from public.channels c
  join public.channel_members cm
    on cm.channel_id = c.id
   and cm.tenant_id = c.tenant_id
  where c.id = new.channel_id
    and c.tenant_id = new.tenant_id
    and c.kind = 'group'
    and cm.user_id <> new.sender_id
    and (cm.notifications_muted_until is null or cm.notifications_muted_until <= now());

  return new;
end;
$$;

revoke all on function private.notify_group_message() from public, anon, authenticated;

create trigger group_message_notifications
  after insert on public.messages
  for each row
  when (new.deleted_at is null and not new.is_hidden)
  execute function private.notify_group_message();

-- Keep a pinned reference valid: when a pinned message is hidden or deleted,
-- the pin is cleared rather than continuing to advertise unavailable content.
create function private.clear_unavailable_group_pin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.deleted_at is not null or new.is_hidden)
     and (old.deleted_at is distinct from new.deleted_at or old.is_hidden is distinct from new.is_hidden) then
    update public.channels
    set pinned_message_id = null
    where pinned_message_id = new.id
      and tenant_id = new.tenant_id;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_unavailable_group_pin() from public, anon, authenticated;

create trigger clear_unavailable_group_pin
  after update of deleted_at, is_hidden on public.messages
  for each row
  execute function private.clear_unavailable_group_pin();

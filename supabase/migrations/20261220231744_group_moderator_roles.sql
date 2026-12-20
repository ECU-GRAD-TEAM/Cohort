-- Only a group owner may appoint or remove moderators.
create function private.set_group_member_role(p_channel uuid, p_user uuid, p_role public.channel_role)
returns public.channel_role
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.channel_role;
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.channel_members owner_member
    join public.channels c on c.id = owner_member.channel_id
    where owner_member.channel_id = p_channel
      and owner_member.user_id = (select auth.uid())
      and owner_member.role = 'owner'
      and c.kind = 'group'
      and c.tenant_id = private.tenant_id()
  ) then
    raise insufficient_privilege;
  end if;

  if p_role = 'owner' then
    raise check_violation;
  end if;

  update public.channel_members cm
  set role = p_role
  where cm.channel_id = p_channel
    and cm.user_id = p_user
    and cm.tenant_id = private.tenant_id()
    and cm.role <> 'owner'
  returning cm.role into v_role;

  if not found then
    raise no_data_found;
  end if;
  return v_role;
end;
$$;

revoke all on function private.set_group_member_role(uuid, uuid, public.channel_role) from public, anon;
grant execute on function private.set_group_member_role(uuid, uuid, public.channel_role) to authenticated;

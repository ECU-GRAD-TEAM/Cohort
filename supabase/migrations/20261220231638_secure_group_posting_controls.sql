-- Members cannot override a moderator's posting restriction on their own row.
revoke update (posting_blocked_until) on public.channel_members from authenticated;

-- Keep the privileged column update behind a private, membership-checked function.
create function private.set_group_member_posting(p_channel uuid, p_user uuid, p_blocked boolean)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_until timestamptz;
begin
  if (select auth.uid()) is null or not private.moderates_channel(p_channel) then
    raise insufficient_privilege;
  end if;

  update public.channel_members cm
  set posting_blocked_until = case when p_blocked then now() + interval '100 years' else null end
  from public.channels c
  where cm.channel_id = c.id
    and c.id = p_channel
    and c.kind = 'group'
    and cm.user_id = p_user
    and cm.tenant_id = private.tenant_id()
  returning cm.posting_blocked_until into v_until;

  if not found then
    raise no_data_found;
  end if;
  return v_until;
end;
$$;

revoke all on function private.set_group_member_posting(uuid, uuid, boolean) from public, anon;
grant execute on function private.set_group_member_posting(uuid, uuid, boolean) to authenticated;

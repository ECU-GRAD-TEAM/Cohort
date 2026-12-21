create or replace function private.notify_survey_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.offering_id is null then
    insert into public.notifications
      (tenant_id,user_id,category,title,body,link,data)
    select new.tenant_id,u.id,'surveys',new.title,
      coalesce(nullif(new.description,''),'A new university survey is available.'),
      '/surveys',jsonb_build_object('surveyId',new.id,'opensAt',new.opens_at)
    from public.users u
    where u.tenant_id=new.tenant_id and u.status='active'
      and u.id is distinct from new.created_by
      and coalesce((select (np.ui_preferences->>'surveys')::boolean
        from public.notification_preferences np
        where np.user_id=u.id and np.tenant_id=u.tenant_id),true);
  end if;
  return new;
end;
$$;

create or replace function private.notify_announcement_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications
    (tenant_id,user_id,category,title,body,link,data)
  select new.tenant_id,u.id,'announcements',new.title,new.body,'/notifications',
    jsonb_build_object('announcementId',new.id,'priority',new.priority)
  from public.users u
  where u.tenant_id=new.tenant_id and u.status='active'
    and u.id is distinct from new.created_by
    and coalesce((select (np.ui_preferences->>'announcements')::boolean
      from public.notification_preferences np
      where np.user_id=u.id and np.tenant_id=u.tenant_id),true)
    and (
      new.audience='tenant'
      or (new.audience='role' and new.role_key='student' and u.user_type='non_staff')
      or (new.audience='role' and new.role_key='instructor' and u.user_type='staff')
    );
  return new;
end;
$$;

drop trigger if exists notify_announcement_publication on public.announcements;
create trigger notify_announcement_publication
  after insert on public.announcements
  for each row execute function private.notify_announcement_publication();

revoke all on function private.notify_announcement_publication() from public, anon, authenticated;

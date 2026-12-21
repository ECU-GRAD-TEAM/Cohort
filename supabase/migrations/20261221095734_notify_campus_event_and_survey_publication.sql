create or replace function private.notify_event_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_published and (tg_op = 'INSERT' or not old.is_published) then
    insert into public.notifications
      (tenant_id,user_id,category,title,body,link,data)
    select new.tenant_id,u.id,'events',new.title,
      coalesce(nullif(new.description,''),'A university event is now open for registration.'),
      '/events',jsonb_build_object('eventId',new.id)
    from public.users u
    where u.tenant_id=new.tenant_id and u.status='active'
      and (new.organizer_id is null or u.id<>new.organizer_id)
      and coalesce((select (np.ui_preferences->>'events')::boolean
        from public.notification_preferences np
        where np.user_id=u.id and np.tenant_id=u.tenant_id),true);
  end if;
  return new;
end;
$$;

create or replace function private.notify_survey_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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
  return new;
end;
$$;

drop trigger if exists notify_event_publication on public.events;
create trigger notify_event_publication
  after insert or update of is_published on public.events
  for each row execute function private.notify_event_publication();

drop trigger if exists notify_survey_publication on public.surveys;
create trigger notify_survey_publication
  after insert on public.surveys
  for each row execute function private.notify_survey_publication();

revoke all on function private.notify_event_publication() from public, anon, authenticated;
revoke all on function private.notify_survey_publication() from public, anon, authenticated;

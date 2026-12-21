create or replace function private.notify_event_registration_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_organizer uuid;
  v_label text;
begin
  if tg_op='UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  select e.title,e.organizer_id into v_title,v_organizer
  from public.events e
  where e.id=new.event_id and e.tenant_id=new.tenant_id;

  v_label := case new.status
    when 'registered' then 'Your event registration is confirmed.'
    when 'waitlisted' then 'You have been added to the event waiting list.'
    when 'cancelled' then 'Your event registration was cancelled.'
    when 'attended' then 'Your event attendance has been recorded.'
    else 'Your event registration was updated.'
  end;

  insert into public.notifications (tenant_id,user_id,category,title,body,link,data)
  select new.tenant_id,new.user_id,'events','Event registration: '||coalesce(v_title,'University event'),
    v_label,'/events',jsonb_build_object('eventId',new.event_id,'status',new.status)
  where coalesce((select (np.ui_preferences->>'events')::boolean
    from public.notification_preferences np
    where np.user_id=new.user_id and np.tenant_id=new.tenant_id),true);

  if v_organizer is not null and v_organizer<>new.user_id and new.status in ('registered','waitlisted') then
    insert into public.notifications (tenant_id,user_id,category,title,body,link,data)
    select new.tenant_id,v_organizer,'events','New event registration: '||coalesce(v_title,'University event'),
      'A participant registration status is '||new.status||'.','/events',
      jsonb_build_object('eventId',new.event_id,'participantId',new.user_id,'status',new.status)
    where coalesce((select (np.ui_preferences->>'events')::boolean
      from public.notification_preferences np
      where np.user_id=v_organizer and np.tenant_id=new.tenant_id),true);
  end if;

  return new;
end;
$$;

drop trigger if exists notify_event_registration_change on public.event_registrations;
create trigger notify_event_registration_change
  after insert or update of status on public.event_registrations
  for each row execute function private.notify_event_registration_change();

revoke all on function private.notify_event_registration_change() from public, anon, authenticated;

create or replace function private.issue_emergency_alert(
  p_title text,
  p_body text,
  p_severity public.severity default 'emergency',
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_alert uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_tenant := private.tenant_id();
  if v_tenant is null or not private.has_permission('emergency.publish') then
    raise exception 'Emergency publishing permission required' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_title, ''))) < 3 or length(btrim(coalesce(p_body, ''))) < 8 then
    raise exception 'An alert title and detailed message are required' using errcode = '22023';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Alert expiry must be in the future' using errcode = '22023';
  end if;

  insert into public.emergency_alerts
    (tenant_id, title, body, severity, issued_by, expires_at)
  values
    (v_tenant, btrim(p_title), btrim(p_body), coalesce(p_severity, 'emergency'), auth.uid(), p_expires_at)
  returning id into v_alert;

  insert into public.emergency_alert_deliveries
    (alert_id, user_id, channel, tenant_id, delivered_at)
  select v_alert, u.id, 'in_app', v_tenant, now()
  from public.users u
  where u.tenant_id = v_tenant and u.status = 'active';

  insert into public.notifications
    (tenant_id, user_id, category, severity, title, body, link, data)
  select v_tenant, u.id, 'emergency_alert', coalesce(p_severity, 'emergency'),
    btrim(p_title), btrim(p_body), '/notifications', jsonb_build_object('alertId', v_alert)
  from public.users u
  where u.tenant_id = v_tenant and u.status = 'active';

  return v_alert;
end;
$$;

revoke all on function private.issue_emergency_alert(text, text, public.severity, timestamptz) from public, anon;
grant execute on function private.issue_emergency_alert(text, text, public.severity, timestamptz) to authenticated;

alter table public.notification_preferences
  add column if not exists ui_preferences jsonb not null default '{}'::jsonb;

alter table public.notification_preferences
  add constraint notification_preferences_ui_preferences_object
  check (jsonb_typeof(ui_preferences) = 'object');

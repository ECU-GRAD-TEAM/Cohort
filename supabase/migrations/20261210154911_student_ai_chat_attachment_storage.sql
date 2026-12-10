-- Persist student chat attachment metadata and store binaries in a private, owner-scoped bucket.
alter table public.ai_conversation_messages
  add column if not exists attachments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5);

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values (
  'student-ai-attachments','student-ai-attachments',false,20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain','text/csv',
    'image/jpeg','image/png','image/webp','image/gif',
    'audio/webm','audio/ogg','audio/mpeg','audio/wav','audio/mp4'
  ]
)
on conflict (id) do update set
  public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "students upload own AI chat attachments" on storage.objects;
create policy "students upload own AI chat attachments"
on storage.objects for insert to authenticated
with check (
  bucket_id='student-ai-attachments'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and exists (
    select 1 from public.ai_conversations c
    where c.id=((storage.foldername(name))[2])::uuid
      and c.user_id=(select auth.uid())
      and c.tenant_id=(select private.tenant_id())
  )
);

drop policy if exists "students read own AI chat attachments" on storage.objects;
create policy "students read own AI chat attachments"
on storage.objects for select to authenticated
using (
  bucket_id='student-ai-attachments'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and exists (
    select 1 from public.ai_conversations c
    where c.id=((storage.foldername(name))[2])::uuid
      and c.user_id=(select auth.uid())
      and c.tenant_id=(select private.tenant_id())
  )
);

drop policy if exists "students delete own AI chat attachments" on storage.objects;
create policy "students delete own AI chat attachments"
on storage.objects for delete to authenticated
using (
  bucket_id='student-ai-attachments'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and exists (
    select 1 from public.ai_conversations c
    where c.id=((storage.foldername(name))[2])::uuid
      and c.user_id=(select auth.uid())
      and c.tenant_id=(select private.tenant_id())
  )
);

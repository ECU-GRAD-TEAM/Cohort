-- Persistent student-assistant conversations and opt-in memory.
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  title text not null default 'New conversation',
  language text not null default 'auto' check (language in ('auto','en','ar')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, tenant_id),
  foreign key (user_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);
create index ai_conversations_owner_updated_idx
  on public.ai_conversations (tenant_id, user_id, updated_at desc);

create table public.ai_conversation_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  role text not null check (role in ('user','assistant')),
  content text not null check (length(content) between 1 and 12000),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  limitations jsonb not null default '[]'::jsonb check (jsonb_typeof(limitations) = 'array'),
  created_at timestamptz not null default now(),
  foreign key (conversation_id, tenant_id) references public.ai_conversations (id, tenant_id) on delete cascade
);
create index ai_conversation_messages_order_idx
  on public.ai_conversation_messages (tenant_id, conversation_id, created_at, id);

create table public.ai_user_memory (
  tenant_id uuid not null,
  user_id uuid not null,
  enabled boolean not null default false,
  memory jsonb not null default '{}'::jsonb check (jsonb_typeof(memory) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id),
  foreign key (user_id, tenant_id) references public.users (id, tenant_id) on delete cascade
);

alter table public.ai_conversations enable row level security;
alter table public.ai_conversation_messages enable row level security;
alter table public.ai_user_memory enable row level security;

create policy "students manage own AI conversations" on public.ai_conversations
 for all to authenticated
 using (tenant_id = (select private.tenant_id()) and user_id = (select auth.uid()))
 with check (tenant_id = (select private.tenant_id()) and user_id = (select auth.uid()));

create policy "students manage messages in own AI conversations" on public.ai_conversation_messages
 for all to authenticated
 using (tenant_id = (select private.tenant_id()) and exists (
   select 1 from public.ai_conversations c
   where c.id = ai_conversation_messages.conversation_id
     and c.tenant_id = ai_conversation_messages.tenant_id
     and c.user_id = (select auth.uid())
 ))
 with check (tenant_id = (select private.tenant_id()) and exists (
   select 1 from public.ai_conversations c
   where c.id = ai_conversation_messages.conversation_id
     and c.tenant_id = ai_conversation_messages.tenant_id
     and c.user_id = (select auth.uid())
 ));

create policy "students manage own AI memory" on public.ai_user_memory
 for all to authenticated
 using (tenant_id = (select private.tenant_id()) and user_id = (select auth.uid()))
 with check (tenant_id = (select private.tenant_id()) and user_id = (select auth.uid()));

grant select, insert, update, delete on public.ai_conversations to authenticated;
grant select, insert, update, delete on public.ai_conversation_messages to authenticated;
grant select, insert, update, delete on public.ai_user_memory to authenticated;

create trigger ai_conversations_touch before update on public.ai_conversations
 for each row execute function private.touch_updated_at();

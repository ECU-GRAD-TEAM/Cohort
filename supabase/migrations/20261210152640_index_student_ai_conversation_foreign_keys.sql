-- Add FK-leading indexes for efficient conversation and memory cascades/lookups.
create index ai_conversations_user_tenant_fk_idx
  on public.ai_conversations (user_id, tenant_id);
create index ai_conversation_messages_conversation_tenant_fk_idx
  on public.ai_conversation_messages (conversation_id, tenant_id);
create index ai_user_memory_user_tenant_fk_idx
  on public.ai_user_memory (user_id, tenant_id);

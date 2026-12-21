-- Reactions are insert/delete-only for members; keep UPDATE and anonymous access closed.
revoke update on public.message_reactions from authenticated;
revoke all privileges on public.message_reactions from anon, public;

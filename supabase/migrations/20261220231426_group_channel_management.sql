-- Group membership is managed by channel owners/moderators. Members may only update their own read/mute state.
revoke update on public.channel_members from authenticated;
grant update (last_read_at, notifications_muted_until, posting_blocked_until) on public.channel_members to authenticated;

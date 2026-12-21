-- Support ticket state and private/public comments must be part of the institutional audit trail.
create trigger tickets_audit
after insert or update or delete on public.tickets
for each row execute function private.audit_row_change();

create trigger ticket_comments_audit
after insert or update or delete on public.ticket_comments
for each row execute function private.audit_row_change();

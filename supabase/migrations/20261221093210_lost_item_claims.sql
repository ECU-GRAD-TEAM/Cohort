create type public.lost_item_claim_status as enum ('pending', 'approved', 'rejected', 'withdrawn');

create table public.lost_item_claims (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  item_id uuid not null references public.lost_items(id) on delete cascade,
  claimant_id uuid not null references public.users(id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 8 and 1000),
  status public.lost_item_claim_status not null default 'pending',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint lost_item_claims_unique_claim unique (item_id, claimant_id)
);

create index lost_item_claims_tenant_status_created_idx
  on public.lost_item_claims (tenant_id, status, created_at desc);
create index lost_item_claims_item_tenant_idx
  on public.lost_item_claims (item_id, tenant_id);
create index lost_item_claims_claimant_tenant_idx
  on public.lost_item_claims (claimant_id, tenant_id);

alter table public.lost_item_claims enable row level security;

grant select, insert, update on public.lost_item_claims to authenticated;

create policy "claimants reporters and campus managers read lost item claims"
on public.lost_item_claims for select to authenticated
using (
  tenant_id = (select private.tenant_id())
  and (
    claimant_id = (select auth.uid())
    or exists (
      select 1 from public.lost_items li
      where li.id = lost_item_claims.item_id
        and li.tenant_id = lost_item_claims.tenant_id
        and li.reporter_id = (select auth.uid())
    )
    or (select private.has_permission('campus.manage'))
  )
);

create policy "students request claims on open found items"
on public.lost_item_claims for insert to authenticated
with check (
  tenant_id = (select private.tenant_id())
  and claimant_id = (select auth.uid())
  and status = 'pending'
  and exists (
    select 1 from public.lost_items li
    where li.id = lost_item_claims.item_id
      and li.tenant_id = lost_item_claims.tenant_id
      and li.kind = 'found'
      and li.status = 'open'
      and li.reporter_id <> (select auth.uid())
  )
);

create policy "claimants may withdraw pending claims"
on public.lost_item_claims for update to authenticated
using (
  tenant_id = (select private.tenant_id())
  and claimant_id = (select auth.uid())
  and status = 'pending'
)
with check (
  tenant_id = (select private.tenant_id())
  and claimant_id = (select auth.uid())
  and status = 'withdrawn'
);

create policy "item reporters may decide pending claims"
on public.lost_item_claims for update to authenticated
using (
  tenant_id = (select private.tenant_id())
  and status = 'pending'
  and exists (
    select 1 from public.lost_items li
    where li.id = lost_item_claims.item_id
      and li.tenant_id = lost_item_claims.tenant_id
      and li.reporter_id = (select auth.uid())
  )
)
with check (
  tenant_id = (select private.tenant_id())
  and status in ('approved', 'rejected')
  and reviewed_by = (select auth.uid())
  and exists (
    select 1 from public.lost_items li
    where li.id = lost_item_claims.item_id
      and li.tenant_id = lost_item_claims.tenant_id
      and li.reporter_id = (select auth.uid())
  )
);

create policy "campus managers may moderate lost item claims"
on public.lost_item_claims for update to authenticated
using (
  tenant_id = (select private.tenant_id())
  and (select private.has_permission('campus.manage'))
)
with check (
  tenant_id = (select private.tenant_id())
  and (select private.has_permission('campus.manage'))
);

create trigger lost_item_claims_audit
  after insert or update or delete on public.lost_item_claims
  for each row execute function private.audit_row_change();

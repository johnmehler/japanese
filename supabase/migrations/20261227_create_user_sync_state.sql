create table if not exists public.user_sync_state (
  user_id uuid not null references auth.users (id) on delete cascade,
  store_key text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, store_key),
  constraint user_sync_state_store_key_check check (
    char_length(store_key) between 1 and 64
  )
);

revoke all on public.user_sync_state from public, anon;
grant select, insert, update, delete on public.user_sync_state to authenticated;

alter table public.user_sync_state enable row level security;

drop policy if exists "Users can read their own sync state" on public.user_sync_state;
create policy "Users can read their own sync state"
  on public.user_sync_state
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own sync state" on public.user_sync_state;
create policy "Users can insert their own sync state"
  on public.user_sync_state
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own sync state" on public.user_sync_state;
create policy "Users can update their own sync state"
  on public.user_sync_state
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own sync state" on public.user_sync_state;
create policy "Users can delete their own sync state"
  on public.user_sync_state
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.set_user_sync_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists user_sync_state_set_updated_at on public.user_sync_state;
create trigger user_sync_state_set_updated_at
  before update on public.user_sync_state
  for each row execute function public.set_user_sync_updated_at();

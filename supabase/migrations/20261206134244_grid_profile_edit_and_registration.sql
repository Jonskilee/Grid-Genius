-- Profile owners can edit only their display fields.
revoke all privileges on public.player_profiles from public, anon, authenticated;
grant select on public.player_profiles to authenticated;
grant insert (id, nickname, avatar), update (nickname, avatar)
  on public.player_profiles to authenticated;
create policy profile_edit on public.player_profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Internal event trigger, never a client RPC.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

create schema if not exists grid_private;
revoke all on schema grid_private from public, anon, authenticated;
create table grid_private.registration_windows (
  bucket text primary key,
  window_start timestamptz not null,
  hits integer not null
);
alter table grid_private.registration_windows enable row level security;
grant usage on schema grid_private to service_role;
grant select, insert, update, delete on grid_private.registration_windows to service_role;

create function public.grid_registration_slot(p_bucket text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  current_window timestamptz := date_trunc('hour', now());
  admitted boolean;
begin
  delete from grid_private.registration_windows where window_start < current_window;
  insert into grid_private.registration_windows as w values (p_bucket, current_window, 1)
  on conflict (bucket) do update set hits = w.hits + 1 where w.hits < 12
  returning true into admitted;
  return coalesce(admitted, false);
end;
$$;
revoke all on function public.grid_registration_slot(text) from public, anon, authenticated;
grant execute on function public.grid_registration_slot(text) to service_role;

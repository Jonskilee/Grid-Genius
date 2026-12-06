-- Only an explicit provisioning migration may initialize a signing identity.
select vault.create_secret('pending','grid_genius_android_identity_v1')
where not exists (select from vault.secrets where name='grid_genius_android_identity_v1');

create function public.android_signing_bundle(candidate text) returns text
language plpgsql security definer set search_path='' as $$
declare saved text; secret_id uuid;
begin
 perform pg_catalog.pg_advisory_xact_lock(1485607581,687);
 select id,decrypted_secret into strict secret_id,saved from vault.decrypted_secrets
 where name='grid_genius_android_identity_v1';
 if saved='pending' then
   if candidate is null or length(candidate) not between 1000 and 18000
      or candidate !~ '^[A-Za-z0-9+/=]+$' then raise exception 'Provisioning required'; end if;
   perform vault.update_secret(secret_id,candidate);
   saved:=candidate;
 end if;
 return saved;
end $$;
revoke all on function public.android_signing_bundle(text) from public,anon,authenticated;
grant execute on function public.android_signing_bundle(text) to service_role;

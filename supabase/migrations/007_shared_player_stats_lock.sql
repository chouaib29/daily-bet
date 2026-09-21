alter table public.player_stats_cache
  alter column payload drop not null;

alter table public.player_stats_cache
  add column if not exists fetching_until timestamptz;

create or replace function public.claim_player_stats_cache(p_cache_key text, p_lease_seconds integer default 60)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare claimed integer;
begin
  insert into public.player_stats_cache (cache_key, payload, expires_at, fetching_until)
  values (p_cache_key, null, now(), now() + make_interval(secs => p_lease_seconds))
  on conflict (cache_key) do update
  set fetching_until = now() + make_interval(secs => p_lease_seconds)
  where (public.player_stats_cache.payload is null or public.player_stats_cache.expires_at <= now())
    and (public.player_stats_cache.fetching_until is null or public.player_stats_cache.fetching_until <= now());

  get diagnostics claimed = row_count;
  return claimed > 0;
end;
$$;

revoke execute on function public.claim_player_stats_cache(text, integer) from public, anon, authenticated;
grant execute on function public.claim_player_stats_cache(text, integer) to service_role;

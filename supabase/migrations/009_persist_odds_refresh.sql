alter table public.matches
  alter column api_id drop not null;

alter table public.matches
  add column if not exists external_id text,
  add column if not exists sport_title text,
  add column if not exists bookmaker text,
  add column if not exists odds jsonb,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists matches_external_id_key on public.matches (external_id) where external_id is not null;

create table if not exists public.odds_refresh_state (
  id integer primary key check (id = 1),
  last_refreshed_at timestamptz,
  refreshing_until timestamptz
);

create or replace function public.claim_odds_refresh(p_min_interval_seconds integer default 43200, p_lease_seconds integer default 300)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare claimed integer;
begin
  insert into public.odds_refresh_state (id, refreshing_until)
  values (1, now() + make_interval(secs => p_lease_seconds))
  on conflict (id) do update
  set refreshing_until = now() + make_interval(secs => p_lease_seconds)
  where (public.odds_refresh_state.last_refreshed_at is null
    or public.odds_refresh_state.last_refreshed_at <= now() - make_interval(secs => p_min_interval_seconds))
    and (public.odds_refresh_state.refreshing_until is null or public.odds_refresh_state.refreshing_until <= now());

  get diagnostics claimed = row_count;
  return claimed > 0;
end;
$$;

revoke execute on function public.claim_odds_refresh(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_odds_refresh(integer, integer) to service_role;
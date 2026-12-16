-- These tables are accessed only by server-side code using service_role.
alter table public.matches enable row level security;
alter table public.odds_refresh_state enable row level security;

revoke all on public.matches from public, anon, authenticated;
revoke all on public.odds_refresh_state from public, anon, authenticated;
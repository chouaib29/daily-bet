create table if not exists public.player_stats_cache (
  cache_key text primary key,
  payload jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.player_stats_cache enable row level security;
revoke all on public.player_stats_cache from public, anon, authenticated;
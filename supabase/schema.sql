-- DailyBet : monnaie virtuelle, sans argent réel.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  pseudo text unique not null,
  coins integer not null default 1000 check (coins >= 0),
  is_admin boolean not null default false,
  last_daily_bonus_at timestamptz,
  rebound_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  api_id integer unique,
  external_id text unique,
  home_team text not null,
  away_team text not null,
  kickoff timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','finished','cancelled')),
  final_score jsonb,
  sport_title text,
  bookmaker text,
  odds jsonb,
  offers jsonb,
  updated_at timestamptz not null default now()
);

create table public.odds_refresh_state (
  id integer primary key check (id = 1),
  last_refreshed_at timestamptz,
  refreshing_until timestamptz
);

create table public.bets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  match_id uuid references public.matches on delete restrict,
  match_ref text not null,
  match_label text not null,
  market text not null check (market in ('1x2','over_under','score_exact','double_chance')),
  selection text not null,
  stake integer not null check (stake >= 10),
  odds numeric(6,2) not null check (odds > 1),
  status text not null default 'pending' check (status in ('pending','won','lost','void')),
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  amount integer not null,
  reason text not null check (reason in ('welcome','daily_bonus','bet_stake','bet_win','rebound')),
  bet_id uuid references public.bets on delete set null,
  created_at timestamptz not null default now()
);

-- A profile and its welcome balance are created atomically when Auth creates a user.
-- This function deliberately runs in Postgres, not in the browser.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, pseudo, coins)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'pseudo'), ''), split_part(new.email, '@', 1)),
    1000
  );
  insert into public.transactions (user_id, amount, reason)
  values (new.id, 1000, 'welcome');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Le classement se déduit du solde contrôlé côté serveur.
create view public.leaderboard as
select id, pseudo, coins, rank() over (order by coins desc) as rank
from public.profiles;

alter table public.profiles enable row level security;
alter table public.matches enable row level security;
alter table public.odds_refresh_state enable row level security;
alter table public.bets enable row level security;
alter table public.transactions enable row level security;
revoke all on public.matches from public, anon, authenticated;
revoke all on public.odds_refresh_state from public, anon, authenticated;
create policy "profiles are readable" on public.profiles for select using (true);
create policy "users read own bets" on public.bets for select using (auth.uid() = user_id);
create policy "users read own transactions" on public.transactions for select using (auth.uid() = user_id);
-- Aucune policy INSERT/UPDATE depuis le client : utiliser des fonctions serveur SECURITY DEFINER.

create or replace function public.place_virtual_bet(
  p_match_ref text, p_match_label text, p_market text, p_selection text, p_stake integer, p_odds numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare current_coins integer; new_bet public.bets;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if p_stake < 10 or p_odds <= 1 then raise exception 'Pari invalide'; end if;
  select coins into current_coins from public.profiles where id = auth.uid() for update;
  if current_coins is null then raise exception 'Profil introuvable'; end if;
  if current_coins < p_stake then raise exception 'Solde insuffisant'; end if;
  insert into public.bets (user_id, match_ref, match_label, market, selection, stake, odds)
  values (auth.uid(), p_match_ref, p_match_label, p_market, p_selection, p_stake, p_odds)
  returning * into new_bet;
  update public.profiles set coins = coins - p_stake where id = auth.uid();
  insert into public.transactions (user_id, amount, reason, bet_id) values (auth.uid(), -p_stake, 'bet_stake', new_bet.id);
  return jsonb_build_object('id', new_bet.id, 'coins', current_coins - p_stake);
end; $$;
grant execute on function public.place_virtual_bet(text, text, text, text, integer, numeric) to authenticated;

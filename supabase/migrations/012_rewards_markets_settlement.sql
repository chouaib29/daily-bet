-- DailyBet : bonus quotidien, rebond, nouveaux marchés et règlement fiable des paris.
-- À exécuter dans le SQL Editor de Supabase après les migrations 001 à 011. Si tu l’as déjà exécutée sous son ancien nom (008_rewards_markets_settlement.sql), inutile de la relancer.

-- 1. Nouvelles colonnes sur les paris -------------------------------------------------
-- selection_key : identifiant technique de la sélection ("1x2:home", "over_under:over:2.5", "score_exact:2-1"…)
-- kickoff       : coup d'envoi, pour rembourser les paris dont le résultat n'arrive jamais.
alter table public.bets add column if not exists selection_key text;
alter table public.bets add column if not exists kickoff timestamptz;
alter table public.bets add column if not exists settled_at timestamptz;
create index if not exists bets_pending_idx on public.bets (status) where status = 'pending';

-- Un remboursement (match annulé ou résultat introuvable) est tracé comme une transaction.
alter table public.transactions drop constraint if exists transactions_reason_check;
alter table public.transactions add constraint transactions_reason_check
  check (reason in ('welcome','daily_bonus','bet_stake','bet_win','bet_refund','rebound'));

-- 2. Placement d'un pari ----------------------------------------------------------------
drop function if exists public.place_virtual_bet(text, text, text, text, integer, numeric);

create or replace function public.place_virtual_bet(
  p_match_ref text, p_match_label text, p_market text, p_selection text, p_selection_key text,
  p_stake integer, p_odds numeric, p_kickoff timestamptz
) returns jsonb language plpgsql security definer set search_path = public as $$
declare current_coins integer; new_bet public.bets;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if p_stake < 10 or p_odds <= 1 then raise exception 'Pari invalide'; end if;
  if p_market not in ('1x2','over_under','score_exact','double_chance') then raise exception 'Marché invalide'; end if;
  if p_kickoff is not null and p_kickoff <= now() then raise exception 'Le match a déjà commencé'; end if;
  select coins into current_coins from public.profiles where id = auth.uid() for update;
  if current_coins is null then raise exception 'Profil introuvable'; end if;
  if current_coins < p_stake then raise exception 'Solde insuffisant'; end if;
  insert into public.bets (user_id, match_ref, match_label, market, selection, selection_key, stake, odds, kickoff)
  values (auth.uid(), p_match_ref, p_match_label, p_market, p_selection, p_selection_key, p_stake, p_odds, p_kickoff)
  returning * into new_bet;
  update public.profiles set coins = coins - p_stake where id = auth.uid();
  insert into public.transactions (user_id, amount, reason, bet_id) values (auth.uid(), -p_stake, 'bet_stake', new_bet.id);
  return jsonb_build_object('id', new_bet.id, 'coins', current_coins - p_stake);
end; $$;

revoke execute on function public.place_virtual_bet(text, text, text, text, text, integer, numeric, timestamptz) from public, anon;
grant execute on function public.place_virtual_bet(text, text, text, text, text, integer, numeric, timestamptz) to authenticated;

-- 3. Règlement : gagné, perdu ou remboursé ---------------------------------------------
drop function if exists public.settle_virtual_bet(uuid, text, text);

create or replace function public.settle_virtual_bet(p_bet_id uuid, p_status text, p_final_score text)
returns void language plpgsql security definer set search_path = public as $$
declare settled_bet public.bets; credit integer;
begin
  if p_status not in ('won', 'lost', 'void') then raise exception 'Statut de pari invalide'; end if;

  update public.bets
  set status = p_status, final_score = coalesce(p_final_score, final_score), settled_at = now()
  where id = p_bet_id and status = 'pending'
  returning * into settled_bet;
  if not found then return; end if; -- déjà réglé : l'opération est idempotente

  if p_status = 'won' then
    credit := round(settled_bet.stake * settled_bet.odds)::integer;
    update public.profiles set coins = coins + credit where id = settled_bet.user_id;
    insert into public.transactions (user_id, amount, reason, bet_id) values (settled_bet.user_id, credit, 'bet_win', settled_bet.id);
  elsif p_status = 'void' then
    update public.profiles set coins = coins + settled_bet.stake where id = settled_bet.user_id;
    insert into public.transactions (user_id, amount, reason, bet_id) values (settled_bet.user_id, settled_bet.stake, 'bet_refund', settled_bet.id);
  end if;
end; $$;

revoke execute on function public.settle_virtual_bet(uuid, text, text) from public, anon, authenticated;
grant execute on function public.settle_virtual_bet(uuid, text, text) to service_role;

-- 4. Bonus quotidien --------------------------------------------------------------------
-- Une fois par jour calendaire (heure de Paris).
create or replace function public.claim_daily_bonus()
returns jsonb language plpgsql security definer set search_path = public as $$
declare bonus constant integer := 100; profile_row public.profiles; today date := (now() at time zone 'Europe/Paris')::date;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  select * into profile_row from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Profil introuvable'; end if;
  if profile_row.last_daily_bonus_at is not null
     and (profile_row.last_daily_bonus_at at time zone 'Europe/Paris')::date >= today then
    raise exception 'Bonus du jour déjà récupéré';
  end if;
  update public.profiles set coins = coins + bonus, last_daily_bonus_at = now() where id = auth.uid();
  insert into public.transactions (user_id, amount, reason) values (auth.uid(), bonus, 'daily_bonus');
  return jsonb_build_object('coins', profile_row.coins + bonus, 'bonus', bonus);
end; $$;

revoke execute on function public.claim_daily_bonus() from public, anon;
grant execute on function public.claim_daily_bonus() to authenticated;

-- 5. Rebond -----------------------------------------------------------------------------
-- Un joueur à court de coins (moins que la mise minimale) et sans pari en attente
-- peut relancer sa partie avec 500 coins. Le nombre de rebonds est affiché sur son profil.
create or replace function public.claim_rebound()
returns jsonb language plpgsql security definer set search_path = public as $$
declare rebound constant integer := 500; profile_row public.profiles;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  select * into profile_row from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'Profil introuvable'; end if;
  if profile_row.coins >= 10 then raise exception 'Le rebond est réservé aux joueurs à court de coins'; end if;
  if exists (select 1 from public.bets where user_id = auth.uid() and status = 'pending') then
    raise exception 'Attends le résultat de tes paris en cours avant de rebondir';
  end if;
  update public.profiles set coins = coins + rebound, rebound_count = rebound_count + 1 where id = auth.uid();
  insert into public.transactions (user_id, amount, reason) values (auth.uid(), rebound, 'rebound');
  return jsonb_build_object('coins', profile_row.coins + rebound, 'rebound_count', profile_row.rebound_count + 1);
end; $$;

revoke execute on function public.claim_rebound() from public, anon;
grant execute on function public.claim_rebound() to authenticated;

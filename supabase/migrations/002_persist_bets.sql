-- Apply this migration in Supabase SQL Editor if schema.sql was already run.
alter table public.bets alter column match_id drop not null;
alter table public.bets add column if not exists match_ref text;
alter table public.bets add column if not exists match_label text;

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

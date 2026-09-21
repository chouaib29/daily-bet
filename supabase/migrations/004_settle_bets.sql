-- Settle one pending bet atomically. Only the server-side service role should execute this.
create or replace function public.settle_virtual_bet(p_bet_id uuid, p_status text)
returns void
language plpgsql
security definer set search_path = public
as $$
declare settled_bet public.bets;
begin
  if p_status not in ('won', 'lost') then
    raise exception 'Statut de pari invalide';
  end if;

  update public.bets
  set status = p_status
  where id = p_bet_id and status = 'pending'
  returning * into settled_bet;

  if not found then return; end if;

  if p_status = 'won' then
    update public.profiles
    set coins = coins + round(settled_bet.stake * settled_bet.odds)::integer
    where id = settled_bet.user_id;
    insert into public.transactions (user_id, amount, reason, bet_id)
    values (settled_bet.user_id, round(settled_bet.stake * settled_bet.odds)::integer, 'bet_win', settled_bet.id);
  end if;
end;
$$;

revoke execute on function public.settle_virtual_bet(uuid, text) from public, anon, authenticated;
grant execute on function public.settle_virtual_bet(uuid, text) to service_role;
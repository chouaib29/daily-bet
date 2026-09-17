-- Remove matches that are no longer available for betting.
-- Bets keep their stored snapshot and are deliberately not deleted.
create or replace function public.cleanup_past_matches()
returns integer
language plpgsql
security definer set search_path = public
as $$
declare deleted_count integer;
begin
  update public.bets bet_row
  set match_id = null
  where bet_row.match_id in (
    select match_row.id
    from public.matches match_row
    where match_row.kickoff <= now()
  );

  delete from public.matches match_row
  where match_row.kickoff <= now();

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke execute on function public.cleanup_past_matches() from public;

-- Clean the existing data as soon as this migration is applied.
select public.cleanup_past_matches();

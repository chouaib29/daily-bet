-- Toutes les cotes proposées pour un match (1X2, double chance, plus/moins 2,5 buts, score exact),
-- figées à chaque mise à jour des cotes. /api/bets valide les paris contre ces valeurs.
alter table public.matches add column if not exists offers jsonb;

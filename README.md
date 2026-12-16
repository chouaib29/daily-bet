# DailyBet

Application de pronostics de football avec des **coins virtuels uniquement** : aucun paiement, retrait ou argent réel. Le but est de faire progresser son solde et son classement.

## Démarrer

```bash
npm install
npm run dev
```

Ouvrir [http://localhost:3000](http://localhost:3000).

## Première version incluse

- Interface responsive inspirée des applications de paris sportifs, en thème sombre.
- Matchs à venir et cotes 1X2 réelles agrégées depuis The Odds API (après configuration de la clé).
- Mise minimale de 10 coins, contrôle du solde et gain potentiel.
- Identité DailyBet et assets fournis intégrés.
- Inscription et connexion e-mail Supabase, profil créé avec 1 000 coins et classement global.

## Production : Supabase et API football

Copiez `.env.example` dans `.env.local` et ajoutez `ODDS_API_KEY`. Les matchs et les cotes sont lus depuis Supabase au chargement. Le bouton de mise à jour appelle The Odds API au maximum une fois toutes les 12 heures, puis stocke les résultats dans `matches`. Les matchs dont le coup d’envoi est passé sont supprimés par `cleanup_past_matches`, tandis que les paris conservent leur historique. Ajoutez `SUPABASE_SERVICE_ROLE_KEY` côté serveur pour autoriser ce stockage sécurisé; cette clé ne doit jamais être exposée au navigateur.

Exécutez ensuite [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor du projet : il crée les tables, les règles RLS et le trigger qui crédite les 1 000 coins de bienvenue à chaque nouveau compte. Si vous aviez déjà appliqué le schéma, exécutez les migrations [`001_auth_profile_trigger.sql`](supabase/migrations/001_auth_profile_trigger.sql), [`002_persist_bets.sql`](supabase/migrations/002_persist_bets.sql), [`003_cleanup_past_matches.sql`](supabase/migrations/003_cleanup_past_matches.sql), [`004_settle_bets.sql`](supabase/migrations/004_settle_bets.sql), [`005_store_bet_scores.sql`](supabase/migrations/005_store_bet_scores.sql), [`006_player_stats_cache.sql`](supabase/migrations/006_player_stats_cache.sql), [`007_shared_player_stats_lock.sql`](supabase/migrations/007_shared_player_stats_lock.sql), [`008_admin_access.sql`](supabase/migrations/008_admin_access.sql), [`009_persist_odds_refresh.sql`](supabase/migrations/009_persist_odds_refresh.sql) et [`010_fix_odds_upsert_constraint.sql`](supabase/migrations/010_fix_odds_upsert_constraint.sql). Pour activer un administrateur, exécutez ensuite la requête `update public.profiles set is_admin = true where id = 'USER_UUID';`. La console est accessible sur `/admin`.

Ne jamais laisser le navigateur mettre à jour un solde ou déterminer un résultat : les transactions et le règlement doivent être exécutés côté serveur.

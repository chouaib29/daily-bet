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

Copiez `.env.example` dans `.env.local` et ajoutez `ODDS_API_KEY`. La route serveur `/api/odds` appelle The Odds API pour les rencontres et prix 1X2 des principales compétitions européennes, en format décimal, avec un cache de 12 heures. La route `/api/bets` récupère aussi les scores terminés et règle les paris. Ajoutez `SUPABASE_SERVICE_ROLE_KEY` côté serveur pour autoriser ce règlement sécurisé; cette clé ne doit jamais être exposée au navigateur.

Exécutez ensuite [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor du projet : il crée les tables, les règles RLS et le trigger qui crédite les 1 000 coins de bienvenue à chaque nouveau compte. Si vous aviez déjà appliqué le schéma, exécutez les migrations [`001_auth_profile_trigger.sql`](supabase/migrations/001_auth_profile_trigger.sql), [`002_persist_bets.sql`](supabase/migrations/002_persist_bets.sql), [`003_cleanup_past_matches.sql`](supabase/migrations/003_cleanup_past_matches.sql), [`004_settle_bets.sql`](supabase/migrations/004_settle_bets.sql), [`005_store_bet_scores.sql`](supabase/migrations/005_store_bet_scores.sql), [`006_player_stats_cache.sql`](supabase/migrations/006_player_stats_cache.sql) et [`007_shared_player_stats_lock.sql`](supabase/migrations/007_shared_player_stats_lock.sql).

Ne jamais laisser le navigateur mettre à jour un solde ou déterminer un résultat : les transactions et le règlement doivent être exécutés côté serveur.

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
- **4 types de paris** : résultat (1X2), double chance (1X, 12, X2), plus/moins de 2,5 buts et score exact (de 0-0 à 3-3).
- **Bonus quotidien** : +100 coins une fois par jour (heure de Paris).
- **Rebond** : +500 coins quand le solde passe sous la mise minimale et qu'aucun pari n'est en attente. Le nombre de rebonds est visible sur le profil.
- **Règlement automatique** de tous les paris, y compris ceux des joueurs qui ne se reconnectent pas, avec remboursement des matchs annulés ou sans résultat.

## Production : Supabase et API football

Copiez `.env.example` dans `.env.local` et ajoutez `ODDS_API_KEY`. La route serveur `/api/odds` appelle The Odds API pour les rencontres et prix 1X2 des principales compétitions européennes, en format décimal, avec un cache de 12 heures. La route `/api/bets` récupère aussi les scores terminés et règle les paris. Ajoutez `SUPABASE_SERVICE_ROLE_KEY` côté serveur pour autoriser ce règlement sécurisé; cette clé ne doit jamais être exposée au navigateur.

Exécutez ensuite [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor du projet : il crée les tables, les règles RLS et le trigger qui crédite les 1 000 coins de bienvenue à chaque nouveau compte. Si vous aviez déjà appliqué le schéma, exécutez les migrations [`001_auth_profile_trigger.sql`](supabase/migrations/001_auth_profile_trigger.sql), [`002_persist_bets.sql`](supabase/migrations/002_persist_bets.sql), [`003_cleanup_past_matches.sql`](supabase/migrations/003_cleanup_past_matches.sql), [`004_settle_bets.sql`](supabase/migrations/004_settle_bets.sql), [`005_store_bet_scores.sql`](supabase/migrations/005_store_bet_scores.sql), [`006_player_stats_cache.sql`](supabase/migrations/006_player_stats_cache.sql) et [`007_shared_player_stats_lock.sql`](supabase/migrations/007_shared_player_stats_lock.sql) et [`008_rewards_markets_settlement.sql`](supabase/migrations/008_rewards_markets_settlement.sql). Sur un projet neuf, exécutez `schema.sql` puis toutes les migrations dans l'ordre.

## Cotes des nouveaux paris

- **Double chance** : cote déduite des cotes 1X2 du bookmaker (`1 / (1/a + 1/b)`).
- **Plus/moins de 2,5 buts** : cotes réelles du marché `totals` de The Odds API. La requête demande désormais `h2h,totals`, ce qui consomme 2 crédits par compétition au lieu de 1.
- **Score exact** : The Odds API ne fournit pas ce marché dans sa requête principale. Les cotes sont calculées par un modèle de Poisson calé sur les cotes 1X2 et plus/moins 2,5, avec une marge de 15 % (`SCORE_MARGIN` dans [`lib/markets.ts`](lib/markets.ts)).

Toutes les cotes sont recalculées côté serveur au moment du pari : le navigateur n'envoie que le match et la sélection.

## Règlement des paris

[`lib/settlement.ts`](lib/settlement.ts) règle les paris en attente de **tous** les joueurs :

- par la tâche planifiée [`vercel.json`](vercel.json), qui appelle `/api/settle` chaque jour à 5 h UTC avec `Authorization: Bearer $CRON_SECRET` (ajoutez `CRON_SECRET` dans les variables Vercel) ;
- au passage, à chaque consultation de « Mes paris » par n'importe quel joueur (au plus une fois toutes les 2 minutes par serveur).

The Odds API ne renvoie les scores que des 3 derniers jours. Un pari dont le match n'a toujours pas de résultat 3 jours après le coup d'envoi (match reporté ou annulé) est **remboursé** (statut `void`). Les anciens paris sans date de coup d'envoi sont remboursés après 45 jours. Les fonctions SQL sont idempotentes : un pari n'est jamais crédité deux fois.

Ne jamais laisser le navigateur mettre à jour un solde ou déterminer un résultat : les transactions et le règlement doivent être exécutés côté serveur.

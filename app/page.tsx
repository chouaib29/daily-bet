"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient, hasSupabaseConfig } from "../lib/supabase/client";
import styles from "./bets.module.css";
import competitionStyles from "./competitions.module.css";
import rewardStyles from "./rewards.module.css";
import { MARKET_LABELS, type MarketKey } from "../lib/markets";

type Offer = { key: string; market: MarketKey; label: string; short: string; odds: number };
type Bet = { team: string; market: string; odd: number; match: string; eventId: string; selectionKey: string };
type PlacedBet = { id: string; match_label: string; selection: string; market: string; odds: number; stake: number; status: string; final_score: string | null; created_at: string };
type Game = { id: string; league: string; kickoff: string; home: string; away: string; bookmaker: string; odds: number[]; offers: Offer[] };
const competitions = [
  { label: "Ligue des Champions", keys: ["champions", "uefa champions"] },
  { label: "Premier League", keys: ["epl", "premier league"] },
  { label: "Ligue 1", keys: ["ligue 1"] },
  { label: "LaLiga", keys: ["laliga", "la liga"] },
];
const initials = (name: string) => name.split(" ").map((word) => word[0]).join("").slice(0, 3).toUpperCase();
const parisDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(date);
const marketTabs: MarketKey[] = ["1x2", "double_chance", "over_under", "score_exact"];
const statusLabels: Record<string, string> = { pending: "PARI EN ATTENTE", won: "GAGNÉ", lost: "PERDU", void: "REMBOURSÉ" };
const MIN_STAKE = 10;
const displayDate = (date: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(date));

export default function Home() {
  const [bet, setBet] = useState<Bet | null>(null);
  const [stake, setStake] = useState("50");
  const [coins, setCoins] = useState<number | null>(null);
  const [lastDailyBonusAt, setLastDailyBonusAt] = useState<string | null>(null);
  const [rewardNotice, setRewardNotice] = useState("");
  const [selectedMarket, setSelectedMarket] = useState<MarketKey>("1x2");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [games, setGames] = useState<Game[]>([]);
  const [feedStatus, setFeedStatus] = useState("Chargement des cotes réelles…");
  const [refreshingOdds, setRefreshingOdds] = useState(false);
  const [lastOddsUpdate, setLastOddsUpdate] = useState<string | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [pseudo, setPseudo] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [placedBets, setPlacedBets] = useState<PlacedBet[]>([]);
  const [showMyBets, setShowMyBets] = useState(false);
  const [selectedCompetition, setSelectedCompetition] = useState("Toutes les ligues");
  const [matchPage, setMatchPage] = useState(1);
  const matchesPerPage = 5;
  const payout = useMemo(() => (Number(stake || 0) * (bet?.odd || 0)).toFixed(0), [stake, bet]);
  const filteredGames = useMemo(() => selectedCompetition === "Toutes les ligues" ? games : games.filter((game) => {
    const competition = competitions.find((item) => item.label === selectedCompetition);
    return competition?.keys.some((key) => game.league.toLowerCase().includes(key)) ?? false;
  }), [games, selectedCompetition]);
  const pendingCount = placedBets.filter((placedBet) => placedBet.status === "pending").length;
  const dailyAvailable = pseudo !== null && coins !== null && (!lastDailyBonusAt || parisDay(new Date(lastDailyBonusAt)) < parisDay(new Date()));
  const reboundAvailable = coins !== null && coins < MIN_STAKE && pendingCount === 0;
  const pageCount = Math.max(1, Math.ceil(filteredGames.length / matchesPerPage));
  const visibleGames = useMemo(() => filteredGames.slice((matchPage - 1) * matchesPerPage, matchPage * matchesPerPage), [matchPage, filteredGames]);
  useEffect(() => {
    fetch("/api/odds").then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setGames(data.matches);
      setLastOddsUpdate(data.lastUpdatedAt ?? null);
      setFeedStatus(data.matches.length ? "" : "Aucune cote disponible pour le moment.");
    }).catch((error: Error) => setFeedStatus(error.message || "Les cotes ne sont pas disponibles."));
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    setNotificationsEnabled(localStorage.getItem("dailybet_notifications") === "true" && Notification.permission === "granted");
  }, []);
  useEffect(() => {
    if (!notificationsEnabled) return;
    const timers = games.map((game) => {
      const delay = new Date(game.kickoff).getTime() - Date.now() - 15 * 60 * 1000;
      if (delay <= 0 || delay > 86_400_000) return null;
      return window.setTimeout(() => new Notification("DailyBet · coup d’envoi bientôt", { body: `${game.home} — ${game.away} commence dans 15 minutes.` }), delay);
    }).filter((timer): timer is number => timer !== null);
    return () => timers.forEach(window.clearTimeout);
  }, [games, notificationsEnabled]);
  async function enableNotifications() {
    if (!("Notification" in window)) return;
    const permission = await Notification.requestPermission();
    const enabled = permission === "granted";
    setNotificationsEnabled(enabled);
    localStorage.setItem("dailybet_notifications", String(enabled));
  }
  async function refreshOdds() {
    setRefreshingOdds(true);
    try {
      const response = await fetch("/api/odds", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setGames(data.matches);
      setLastOddsUpdate(data.lastUpdatedAt ?? null);
      setFeedStatus(data.matches.length ? "" : "Aucune cote disponible pour le moment.");
    } catch (error) {
      setFeedStatus(error instanceof Error ? error.message : "Impossible de mettre à jour les cotes.");
    } finally {
      setRefreshingOdds(false);
    }
  }
  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: profile } = await supabase.from("profiles").select("pseudo,coins,is_admin,last_daily_bonus_at").eq("id", data.user.id).single();
      setPseudo(profile?.pseudo ?? data.user.email?.split("@")[0] ?? "Joueur");
      setIsAdmin(profile?.is_admin === true);
      if (profile?.coins !== undefined) setCoins(profile.coins);
      setLastDailyBonusAt(profile?.last_daily_bonus_at ?? null);
      const session = await supabase.auth.getSession();
      if (!session.data.session) return;
      const response = await fetch("/api/bets", { headers: { Authorization: `Bearer ${session.data.session.access_token}` }, cache: "no-store" });
      if (response.ok) {
        const result = (await response.json()) as { bets: PlacedBet[]; coins: number | null };
        const history = result.bets;
        // Le règlement a pu créditer des gains : on reprend le solde renvoyé par le serveur.
        if (result.coins !== null) setCoins(result.coins);
        let previous: Record<string, string> = {};
        try {
          const storedStatuses = localStorage.getItem("dailybet_bet_statuses");
          if (storedStatuses) previous = JSON.parse(storedStatuses) as Record<string, string>;
        } catch {
          localStorage.removeItem("dailybet_bet_statuses");
        }
        if (notificationsEnabled && "Notification" in window && Notification.permission === "granted") history.forEach((placedBet) => {
          if (previous[placedBet.id] && previous[placedBet.id] !== placedBet.status && placedBet.status !== "pending") new Notification(`DailyBet · pari ${placedBet.status === "won" ? "gagné" : placedBet.status === "void" ? "remboursé" : "perdu"}`, { body: `${placedBet.match_label.split("\n")[0]} · ${placedBet.final_score ?? "Résultat disponible"}` });
        });
        localStorage.setItem("dailybet_bet_statuses", JSON.stringify(Object.fromEntries(history.map((placedBet) => [placedBet.id, placedBet.status]))));
        setPlacedBets(history);
      }
    });
  }, [notificationsEnabled]);
  useEffect(() => { setMatchPage(1); }, [selectedCompetition]);
  function choose(game: Game, offer: Offer) {
    setBet({ team: offer.label, market: MARKET_LABELS[offer.market], odd: offer.odds, match: `${game.home} — ${game.away}`, eventId: game.id, selectionKey: offer.key }); setNotice("");
  }
  async function accessToken() {
    if (!hasSupabaseConfig()) return null;
    const { data } = await createClient().auth.getSession();
    return data.session?.access_token ?? null;
  }
  async function placeBet() {
    const amount = Number(stake);
    if (!bet || busy) return;
    if (!Number.isInteger(amount) || amount < MIN_STAKE) return setNotice(`La mise minimale est de ${MIN_STAKE} coins (nombre entier).`);
    const token = await accessToken();
    if (!token || coins === null) return setNotice("Connecte-toi pour placer un pari.");
    if (amount > coins) return setNotice("Solde insuffisant pour cette mise.");
    setBusy(true);
    const response = await fetch("/api/bets", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ eventId: bet.eventId, selectionKey: bet.selectionKey, stake: amount }) });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) return setNotice(result.message ?? "Impossible d’enregistrer ce pari.");
    const market = bet.selectionKey.split(":")[0];
    setPlacedBets((current) => [{ id: result.id, match_label: bet.match, selection: bet.team, market, odds: result.odds ?? bet.odd, stake: amount, status: "pending", final_score: null, created_at: new Date().toISOString() }, ...current]);
    setCoins(result.coins); setNotice("Pari enregistré dans ton compte ! Bonne chance ⚽"); setBet(null); setStake("50");
  }
  async function claim(action: "daily" | "rebound") {
    if (busy) return;
    const token = await accessToken();
    if (!token) return setRewardNotice("Connecte-toi pour récupérer tes récompenses.");
    setBusy(true);
    const response = await fetch("/api/rewards", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action }) });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) return setRewardNotice(result.message ?? "Récompense indisponible.");
    setCoins(result.coins);
    if (action === "daily") setLastDailyBonusAt(new Date().toISOString());
    setRewardNotice(action === "daily" ? `+${result.bonus} coins : bonus du jour récupéré !` : "+500 coins : c’est reparti !");
  }
  const offerButton = (game: Game, offer: Offer) => <button key={offer.key} onClick={() => choose(game, offer)} className={bet?.eventId === game.id && bet.selectionKey === offer.key ? "chosen" : ""} title={offer.label}><span>{offer.short}</span><b>{offer.odds.toFixed(2)}</b></button>;
  const marketRow = (game: Game) => {
    const offers = (game.offers ?? []).filter((offer) => offer.market === selectedMarket);
    if (offers.length === 0) return <p className={rewardStyles.unavailable}>{selectedMarket === "1x2" ? "Cotes indisponibles pour ce match." : "Marché disponible à la prochaine mise à jour des cotes."}</p>;
    if (selectedMarket === "score_exact") return <div className={rewardStyles.scoreGrid}>{offers.map((offer) => offerButton(game, offer))}</div>;
    return <div className="odds">{offers.map((offer) => offerButton(game, offer))}</div>;
  };
  return <main>{!showMyBets && <div className="odds-tools"><button className="odds-refresh" onClick={refreshOdds} disabled={refreshingOdds}>{refreshingOdds ? "Mise à jour…" : "Mettre à jour les cotes"}</button>{lastOddsUpdate && <small>Dernière mise à jour : {new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(lastOddsUpdate))}</small>}</div>}{pseudo && <button className="notifications-toggle" onClick={enableNotifications}>{notificationsEnabled ? "Notifications activées" : "Activer les notifications"}</button>}{!showMyBets && !feedStatus && pageCount > 1 && <div className="pagination"><button disabled={matchPage === 1} onClick={() => setMatchPage((page) => page - 1)}>←</button><span>Page {matchPage} / {pageCount}</span><button disabled={matchPage === pageCount} onClick={() => setMatchPage((page) => page + 1)}>→</button></div>}
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-ball">◉</span>DAILY<span>BET</span></a>
      <nav><a className="active" href="#matches">Matchs</a><a href="/leaderboard">Classement</a><a href={pseudo ? "/profile" : "/auth"}>{pseudo ? "Mon profil" : "Connexion"}</a>{isAdmin && <a className="admin-link" href="/admin">Admin</a>}</nav>
      <div className="wallet"><span>◈</span><b>{coins === null ? "—" : coins.toLocaleString("fr-FR")}</b><small>coins</small></div>
      <a className="avatar" href={pseudo ? "/profile" : "/auth"} title={pseudo ?? "Se connecter"} aria-label={pseudo ? `Profil de ${pseudo}` : "Se connecter"}>{pseudo ? pseudo.slice(0, 2).toUpperCase() : "?"}</a>
    </header>
    <section className="hero"><div><p className="eyebrow">⚡ FOOTBALL · PRONOSTICS · FUN</p><h1>Le match est lancé.<br/><em>À toi de jouer.</em></h1><p className="hero-copy">Pronostique les plus grands matchs, fais grandir ta bankroll et grimpe dans le classement.</p><a className="primary" href="#matches">Voir les matchs <span>→</span></a></div><div className="hero-art"><div className="glow-ball">⚽</div><div className="floating-card"><span>TON SOLDE</span><strong>{coins === null ? "—" : coins.toLocaleString("fr-FR")} <small>coins</small></strong><p>+120 cette semaine <b>↗</b></p></div></div></section>
    <section className="content" id="matches"><aside><p className="aside-title">SPORTS</p><button onClick={() => { setShowMyBets(false); setSelectedCompetition("Toutes les ligues"); }} className={`sport ${!showMyBets && selectedCompetition === "Toutes les ligues" ? "selected" : ""}`}>⚽ <span>Football</span><b>{games.length}</b></button><button onClick={() => setShowMyBets(true)} className={`sport ${showMyBets ? "selected" : ""}`}>☆ <span>Mes paris</span><b>{placedBets.length || ""}</b></button><hr/><p className="aside-title">COMPÉTITIONS</p>{competitions.map((competition) => <button key={competition.label} onClick={() => { setShowMyBets(false); setSelectedCompetition(competition.label); }} className={`${competitionStyles.button} ${selectedCompetition === competition.label && !showMyBets ? competitionStyles.buttonActive : ""}`}>{competition.label === "Ligue des Champions" ? "🇪🇺" : competition.label === "Premier League" ? "🏴" : competition.label === "Ligue 1" ? "🇫🇷" : "🇪🇸"} <span>{competition.label}</span></button>)}</aside>
      <div className="matches"><div className="section-head"><div><p className="eyebrow">{showMyBets ? "MES PRONOSTICS" : "À VENIR · COTES RÉELLES"}</p><h2>{showMyBets ? "Mes paris" : selectedCompetition === "Toutes les ligues" ? "Les matchs à ne pas rater" : selectedCompetition}</h2></div>{!showMyBets && <button className="outline">Actualisation auto · 24 h</button>}</div>{showMyBets ? <div className={styles.list}>{placedBets.length === 0 ? <div className={styles.empty}><b>Tu n’as encore aucun pari.</b><p>Choisis une cote sur un match pour créer ton premier pronostic.</p><button className="place" onClick={() => setShowMyBets(false)}>Voir les matchs</button></div> : placedBets.map((placedBet) => <article className={styles.card} key={placedBet.id}><div className={styles.cardHeader}><span className={rewardStyles[`status_${placedBet.status}`]}>{statusLabels[placedBet.status] ?? placedBet.status.toUpperCase()}</span><time>{new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(placedBet.created_at))}</time></div><div className={styles.cardBody}><div className={styles.match}><small>{placedBet.final_score ? `${placedBet.match_label}\nScore final : ${placedBet.final_score}` : placedBet.match_label}</small><strong>{placedBet.selection}</strong><span>{MARKET_LABELS[placedBet.market as MarketKey] ?? placedBet.market}</span></div><div className={styles.metrics}><div><small>COTE</small><b>{Number(placedBet.odds).toFixed(2)}</b></div><div><small>MISE</small><b>{placedBet.stake} <em>coins</em></b></div><div className={styles.gain}><small>{placedBet.status === "won" ? "GAIN" : placedBet.status === "void" ? "REMBOURSÉ" : "GAIN POTENTIEL"}</small><b>{placedBet.status === "void" ? placedBet.stake : placedBet.status === "lost" ? 0 : Math.round(placedBet.stake * Number(placedBet.odds))} <em>coins</em></b></div></div></div></article>)}</div> : <><div className="filters"><button onClick={() => setSelectedCompetition("Toutes les ligues")} className={`filter ${selectedCompetition === "Toutes les ligues" ? "on" : ""}`}>Toutes les ligues</button>{marketTabs.map((market) => <button key={market} onClick={() => setSelectedMarket(market)} className={`filter ${selectedMarket === market ? "on" : ""}`}>{market === "1x2" ? "1X2" : MARKET_LABELS[market]}</button>)}</div>{feedStatus && <div className="feed-status">{feedStatus}</div>}{!feedStatus && visibleGames.length === 0 && <div className={styles.empty}><b>Aucun match à venir dans cette compétition.</b><p>Les cotes sont actualisées chaque jour.</p></div>}{visibleGames.map((game) => <article className="game" key={game.id}><div className="game-meta"><span>{game.league}</span><time>{displayDate(game.kickoff)}</time></div><div className="teams"><div><b className="crest">{initials(game.home)}</b><strong>{game.home}</strong></div><span className="versus">VS</span><div><b className="crest alt">{initials(game.away)}</b><strong>{game.away}</strong></div></div><div className="market"><div className="market-heading"><small>{MARKET_LABELS[selectedMarket].toUpperCase()}</small><small>{selectedMarket === "score_exact" ? "COTES DAILYBET" : `COTES ${game.bookmaker.toUpperCase()}`}</small></div>{marketRow(game)}</div></article>)}</>}</div>
      <aside className="slip"><div className="slip-title"><h3>Mon pari</h3><span>{bet ? "1 sélection" : "0 sélection"}</span></div>{bet ? <><div className="picked"><div><small>{bet.match}</small><b>{bet.team}</b><span>{bet.market}</span></div><strong>{bet.odd.toFixed(2)} <button onClick={() => setBet(null)}>×</button></strong></div><label>Mise (coins)<input value={stake} onChange={(e) => setStake(e.target.value)} type="number" min={MIN_STAKE} step="1" /></label><div className="return"><span>Gain potentiel</span><b>{payout} <small>coins</small></b></div><button onClick={placeBet} className="place" disabled={busy}>{busy ? "Patiente…" : "Placer mon pari"}</button></> : <div className="empty"><div>◌</div><b>Ton coupon est vide</b><p>Clique sur une cote pour ajouter une sélection.</p></div>} {notice && <p className="notice">{notice}</p>}
        {pseudo && coins !== null && <div className={rewardStyles.rewards}><p className={rewardStyles.title}>RÉCOMPENSES</p>
          <button className={rewardStyles.reward} disabled={!dailyAvailable || busy} onClick={() => claim("daily")}><span>🎁 Bonus du jour</span><b>{dailyAvailable ? "+100" : "Demain"}</b></button>
          {coins < MIN_STAKE && <button className={rewardStyles.reward} disabled={!reboundAvailable || busy} onClick={() => claim("rebound")}><span>🔁 Rebond</span><b>{reboundAvailable ? "+500" : `${pendingCount} pari${pendingCount > 1 ? "s" : ""} en cours`}</b></button>}
          {rewardNotice && <p className={rewardStyles.message}>{rewardNotice}</p>}
        </div>}
        <p className="virtual">✦ 100% coins virtuels · aucun argent réel</p></aside>
    </section><footer>© 2026 DAILYBET <span>Joue pour le plaisir. Toujours.</span></footer>
  </main>;
}

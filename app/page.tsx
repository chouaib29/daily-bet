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
type Game = { id: string; league: string; kickoff: string; home: string; away: string; bookmaker: string; offers: Offer[] };
type Profile = { pseudo: string; coins: number; last_daily_bonus_at: string | null; rebound_count: number };
const competitions = [
  { label: "Ligue des Champions", keys: ["champions", "uefa champions"] },
  { label: "Premier League", keys: ["epl", "premier league"] },
  { label: "Ligue 1", keys: ["ligue 1"] },
  { label: "LaLiga", keys: ["laliga", "la liga"] },
];
const initials = (name: string) => name.split(" ").map((word) => word[0]).join("").slice(0, 3).toUpperCase();
const displayDate = (date: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(date));

const parisDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(date);
const marketTabs: MarketKey[] = ["1x2", "double_chance", "over_under", "score_exact"];
const statusLabels: Record<string, string> = { pending: "PARI EN ATTENTE", won: "GAGNÉ", lost: "PERDU", void: "REMBOURSÉ" };
const MIN_STAKE = 10;

export default function Home() {
  const [bet, setBet] = useState<Bet | null>(null);
  const [stake, setStake] = useState("50");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState("");
  const [rewardNotice, setRewardNotice] = useState("");
  const [games, setGames] = useState<Game[]>([]);
  const [feedStatus, setFeedStatus] = useState("Chargement des cotes réelles…");
  const [placedBets, setPlacedBets] = useState<PlacedBet[]>([]);
  const [showMyBets, setShowMyBets] = useState(false);
  const [selectedCompetition, setSelectedCompetition] = useState("Toutes les ligues");
  const [selectedMarket, setSelectedMarket] = useState<MarketKey>("1x2");
  const [busy, setBusy] = useState(false);
  const coins = profile?.coins ?? null;
  const pseudo = profile?.pseudo ?? null;
  const payout = useMemo(() => (Number(stake || 0) * (bet?.odd || 0)).toFixed(0), [stake, bet]);
  const visibleGames = useMemo(() => selectedCompetition === "Toutes les ligues" ? games : games.filter((game) => {
    const competition = competitions.find((item) => item.label === selectedCompetition);
    return competition?.keys.some((key) => game.league.toLowerCase().includes(key)) ?? false;
  }), [games, selectedCompetition]);
  const pendingCount = placedBets.filter((placedBet) => placedBet.status === "pending").length;
  const dailyAvailable = profile !== null && (!profile.last_daily_bonus_at || parisDay(new Date(profile.last_daily_bonus_at)) < parisDay(new Date()));
  const reboundAvailable = profile !== null && profile.coins < MIN_STAKE && pendingCount === 0;

  async function accessToken() {
    if (!hasSupabaseConfig()) return null;
    const { data } = await createClient().auth.getSession();
    return data.session?.access_token ?? null;
  }
  async function loadAccount() {
    if (!hasSupabaseConfig()) return;
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const { data: record } = await supabase.from("profiles").select("pseudo,coins,last_daily_bonus_at,rebound_count").eq("id", data.user.id).single();
    setProfile(record ?? { pseudo: data.user.email?.split("@")[0] ?? "Joueur", coins: 0, last_daily_bonus_at: null, rebound_count: 0 });
    const token = await accessToken();
    if (!token) return;
    const response = await fetch("/api/bets", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!response.ok) return;
    const result = (await response.json()) as { bets: PlacedBet[]; coins: number | null };
    setPlacedBets(result.bets);
    // Le règlement a pu créditer des gains : on reprend le solde renvoyé par le serveur.
    if (result.coins !== null) setProfile((current) => current && { ...current, coins: result.coins as number });
  }
  useEffect(() => {
    fetch("/api/odds").then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setGames(data.matches);
      setFeedStatus(data.matches.length ? "" : "Aucune cote disponible pour le moment.");
    }).catch((error: Error) => setFeedStatus(error.message || "Les cotes ne sont pas disponibles."));
    loadAccount();
  }, []);
  function choose(game: Game, offer: Offer) {
    setBet({ team: offer.label, market: MARKET_LABELS[offer.market], odd: offer.odds, match: `${game.home} — ${game.away}`, eventId: game.id, selectionKey: offer.key }); setNotice("");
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
    setProfile((current) => current && { ...current, coins: result.coins });
    setNotice("Pari enregistré dans ton compte ! Bonne chance ⚽"); setBet(null); setStake("50");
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
    setProfile((current) => current && (action === "daily"
      ? { ...current, coins: result.coins, last_daily_bonus_at: new Date().toISOString() }
      : { ...current, coins: result.coins, rebound_count: result.rebound_count }));
    setRewardNotice(action === "daily" ? `+${result.bonus} coins : bonus du jour récupéré !` : "+500 coins : c’est reparti !");
  }
  const offerButton = (game: Game, offer: Offer) => <button key={offer.key} onClick={() => choose(game, offer)} className={bet?.eventId === game.id && bet.selectionKey === offer.key ? "chosen" : ""} title={offer.label}><span>{offer.short}</span><b>{offer.odds.toFixed(2)}</b></button>;
  const marketRow = (game: Game) => {
    const offers = game.offers.filter((offer) => offer.market === selectedMarket);
    if (offers.length === 0) return <p className={rewardStyles.unavailable}>Marché indisponible pour ce match.</p>;
    if (selectedMarket === "score_exact") return <div className={rewardStyles.scoreGrid}>{offers.map((offer) => offerButton(game, offer))}</div>;
    return <div className="odds">{offers.map((offer) => offerButton(game, offer))}</div>;
  };
  return <main>
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-ball">◉</span>DAILY<span>BET</span></a>
      <nav><a className="active" href="#matches">Matchs</a><a href="/leaderboard">Classement</a><a href={pseudo ? "/profile" : "/auth"}>{pseudo ? "Mon profil" : "Connexion"}</a></nav>
      <div className="wallet"><span>◈</span><b>{coins === null ? "—" : coins.toLocaleString("fr-FR")}</b><small>coins</small></div>
      <a className="avatar" href={pseudo ? "/profile" : "/auth"} title={pseudo ?? "Se connecter"} aria-label={pseudo ? `Profil de ${pseudo}` : "Se connecter"}>{pseudo ? pseudo.slice(0, 2).toUpperCase() : "?"}</a>
    </header>
    <section className="hero"><div><p className="eyebrow">⚡ FOOTBALL · PRONOSTICS · FUN</p><h1>Le match est lancé.<br/><em>À toi de jouer.</em></h1><p className="hero-copy">Pronostique les plus grands matchs, fais grandir ta bankroll et grimpe dans le classement.</p><a className="primary" href="#matches">Voir les matchs <span>→</span></a></div><div className="hero-art"><div className="glow-ball">⚽</div><div className="floating-card"><span>TON SOLDE</span><strong>{coins === null ? "—" : coins.toLocaleString("fr-FR")} <small>coins</small></strong><p>+120 cette semaine <b>↗</b></p></div></div></section>
    <section className="content" id="matches"><aside><p className="aside-title">SPORTS</p><button onClick={() => { setShowMyBets(false); setSelectedCompetition("Toutes les ligues"); }} className={`sport ${!showMyBets && selectedCompetition === "Toutes les ligues" ? "selected" : ""}`}>⚽ <span>Football</span><b>{games.length}</b></button><button onClick={() => { setShowMyBets(true); loadAccount(); }} className={`sport ${showMyBets ? "selected" : ""}`}>☆ <span>Mes paris</span><b>{placedBets.length || ""}</b></button><hr/><p className="aside-title">COMPÉTITIONS</p>{competitions.map((competition) => <button key={competition.label} onClick={() => { setShowMyBets(false); setSelectedCompetition(competition.label); }} className={`${competitionStyles.button} ${selectedCompetition === competition.label && !showMyBets ? competitionStyles.buttonActive : ""}`}>{competition.label === "Ligue des Champions" ? "🇪🇺" : competition.label === "Premier League" ? "🏴" : competition.label === "Ligue 1" ? "🇫🇷" : "🇪🇸"} <span>{competition.label}</span></button>)}</aside>
      <div className="matches"><div className="section-head"><div><p className="eyebrow">{showMyBets ? "MES PRONOSTICS" : "À VENIR · COTES RÉELLES"}</p><h2>{showMyBets ? "Mes paris" : selectedCompetition === "Toutes les ligues" ? "Les matchs à ne pas rater" : selectedCompetition}</h2></div>{!showMyBets && <button className="outline">Actualisation auto · 24 h</button>}</div>{showMyBets ? <div className={styles.list}>{placedBets.length === 0 ? <div className={styles.empty}><b>Tu n’as encore aucun pari.</b><p>Choisis une cote sur un match pour créer ton premier pronostic.</p><button className="place" onClick={() => setShowMyBets(false)}>Voir les matchs</button></div> : placedBets.map((placedBet) => <article className={styles.card} key={placedBet.id}><div className={styles.cardHeader}><span className={rewardStyles[`status_${placedBet.status}`]}>{statusLabels[placedBet.status] ?? placedBet.status.toUpperCase()}</span><time>{new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(placedBet.created_at))}</time></div><div className={styles.cardBody}><div className={styles.match}><small>{placedBet.final_score ? `${placedBet.match_label}\nScore final : ${placedBet.final_score}` : placedBet.match_label}</small><strong>{placedBet.selection}</strong><span>{MARKET_LABELS[placedBet.market as MarketKey] ?? placedBet.market}</span></div><div className={styles.metrics}><div><small>COTE</small><b>{Number(placedBet.odds).toFixed(2)}</b></div><div><small>MISE</small><b>{placedBet.stake} <em>coins</em></b></div><div className={styles.gain}><small>{placedBet.status === "won" ? "GAIN" : placedBet.status === "void" ? "REMBOURSÉ" : "GAIN POTENTIEL"}</small><b>{placedBet.status === "void" ? placedBet.stake : placedBet.status === "lost" ? 0 : Math.round(placedBet.stake * Number(placedBet.odds))} <em>coins</em></b></div></div></div></article>)}</div> : <><div className="filters">{marketTabs.map((market) => <button key={market} onClick={() => setSelectedMarket(market)} className={`filter ${selectedMarket === market ? "on" : ""}`}>{market === "1x2" ? "1X2" : MARKET_LABELS[market]}</button>)}</div>{feedStatus && <div className="feed-status">{feedStatus}</div>}{!feedStatus && visibleGames.length === 0 && <div className={styles.empty}><b>Aucun match à venir dans cette compétition.</b><p>Les cotes sont actualisées chaque jour.</p></div>}{visibleGames.map((game) => <article className="game" key={game.id}><div className="game-meta"><span>{game.league}</span><time>{displayDate(game.kickoff)}</time></div><div className="teams"><div><b className="crest">{initials(game.home)}</b><strong>{game.home}</strong></div><span className="versus">VS</span><div><b className="crest alt">{initials(game.away)}</b><strong>{game.away}</strong></div></div><div className="market"><div className="market-heading"><small>{MARKET_LABELS[selectedMarket].toUpperCase()}</small><small>{selectedMarket === "score_exact" ? "COTES DAILYBET" : `COTES ${game.bookmaker.toUpperCase()}`}</small></div>{marketRow(game)}</div></article>)}</>}</div>
      <aside className="slip"><div className="slip-title"><h3>Mon pari</h3><span>{bet ? "1 sélection" : "0 sélection"}</span></div>{bet ? <><div className="picked"><div><small>{bet.match}</small><b>{bet.team}</b><span>{bet.market}</span></div><strong>{bet.odd.toFixed(2)} <button onClick={() => setBet(null)}>×</button></strong></div><label>Mise (coins)<input value={stake} onChange={(e) => setStake(e.target.value)} type="number" min={MIN_STAKE} step="1" /></label><div className="return"><span>Gain potentiel</span><b>{payout} <small>coins</small></b></div><button onClick={placeBet} className="place" disabled={busy}>{busy ? "Patiente…" : "Placer mon pari"}</button></> : <div className="empty"><div>◌</div><b>Ton coupon est vide</b><p>Clique sur une cote pour ajouter une sélection.</p></div>} {notice && <p className="notice">{notice}</p>}
        {profile && <div className={rewardStyles.rewards}><p className={rewardStyles.title}>RÉCOMPENSES</p>
          <button className={rewardStyles.reward} disabled={!dailyAvailable || busy} onClick={() => claim("daily")}><span>🎁 Bonus du jour</span><b>{dailyAvailable ? "+100" : "Demain"}</b></button>
          {(reboundAvailable || profile.coins < MIN_STAKE) && <button className={rewardStyles.reward} disabled={!reboundAvailable || busy} onClick={() => claim("rebound")}><span>🔁 Rebond</span><b>{reboundAvailable ? "+500" : `${pendingCount} pari${pendingCount > 1 ? "s" : ""} en cours`}</b></button>}
          {rewardNotice && <p className={rewardStyles.message}>{rewardNotice}</p>}
        </div>}
        <p className="virtual">✦ 100% coins virtuels · aucun argent réel</p></aside>
    </section><footer>© 2026 DAILYBET <span>Joue pour le plaisir. Toujours.</span></footer>
  </main>;
}

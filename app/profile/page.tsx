"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, hasSupabaseConfig } from "../../lib/supabase/client";
import styles from "./profile.module.css";

type Profile = { pseudo: string; coins: number; rebound_count: number };
type Bet = { id: string; match_ref: string; match_label: string; selection: string; odds: number; stake: number; status: "pending" | "won" | "lost" | "void"; final_score: string | null; created_at: string };

type Filter = "all" | Bet["status"];
const formatDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const dayKey = (value: string) => new Intl.DateTimeFormat("fr-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bets, setBets] = useState<Bet[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [message, setMessage] = useState("Chargement de ton profil…");

  useEffect(() => {
    if (!hasSupabaseConfig()) return router.replace("/auth");
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return router.replace("/auth");
      const [{ data: record, error }, sessionResult] = await Promise.all([
        supabase.from("profiles").select("pseudo,coins,rebound_count").eq("id", data.user.id).single(),
        supabase.auth.getSession(),
      ]);
      if (error || !sessionResult.data.session) return setMessage(error?.message ?? "Session invalide.");
      const response = await fetch("/api/bets", { headers: { Authorization: `Bearer ${sessionResult.data.session.access_token}` }, cache: "no-store" });
      const history = response.ok ? ((await response.json()) as { bets: Bet[] }).bets : [];
      setProfile(record); setBets(history); setMessage("");
    });
  }, [router]);

  const settled = bets.filter((bet) => bet.status === "won" || bet.status === "lost");
  const won = bets.filter((bet) => bet.status === "won");
  const totalStaked = settled.reduce((sum, bet) => sum + bet.stake, 0);
  const totalReturns = won.reduce((sum, bet) => sum + Math.round(bet.stake * Number(bet.odds)), 0);
  const successRate = settled.length ? Math.round((won.length / settled.length) * 100) : 0;
  const net = totalReturns - totalStaked;
  const firstNonWinning = bets.findIndex((bet) => bet.status !== "won");
  const currentStreak = firstNonWinning === -1 ? bets.length : firstNonWinning;
  const winningDays = new Set(won.map((bet) => dayKey(bet.created_at)));
  const dailyStreak = [...winningDays].sort().reduce((streak, day, index, days) => index === 0 || new Date(day).getTime() - new Date(days[index - 1]).getTime() === 86_400_000 ? streak + 1 : 1, 0);
  const filteredBets = useMemo(() => filter === "all" ? bets : bets.filter((bet) => bet.status === filter), [bets, filter]);

  async function signOut() { await createClient().auth.signOut(); router.replace("/"); router.refresh(); }
  const statusLabel = (status: Bet["status"]) => status === "pending" ? "En attente" : status === "won" ? "Gagné" : status === "lost" ? "Perdu" : "Remboursé";

  return <main className={styles.page}><header className={styles.header}><a className={styles.brand} href="/"><span>◉</span>DAILY<b>BET</b></a><a className={styles.back} href="/">Retour aux matchs</a></header>{profile ? <div className={styles.shell}><section className={styles.intro}><div><p className={styles.eyebrow}>MON ESPACE</p><h1>{profile.pseudo}</h1><p>Ton historique, tes performances et tes prochains objectifs.</p></div><div className={styles.balance}><small>SOLDE ACTUEL</small><strong>{profile.coins.toLocaleString("fr-FR")}</strong><span>coins</span></div></section><section className={styles.stats}><article><small>TAUX DE RÉUSSITE</small><strong>{successRate}%</strong><span>{won.length} gagnés sur {settled.length} réglés</span></article><article><small>GAINS NETS</small><strong className={net >= 0 ? styles.positive : styles.negative}>{net >= 0 ? "+" : ""}{net.toLocaleString("fr-FR")}</strong><span>coins depuis le début</span></article><article><small>SÉRIE ACTUELLE</small><strong>{currentStreak}</strong><span>pronostic{currentStreak > 1 ? "s" : ""} gagnant{currentStreak > 1 ? "s" : ""}</span></article><article><small>SÉRIE QUOTIDIENNE</small><strong>{dailyStreak}</strong><span>jour{dailyStreak > 1 ? "s" : ""} actif{dailyStreak > 1 ? "s" : ""}</span></article></section><section className={styles.goal}><div><p className={styles.eyebrow}>OBJECTIF EN COURS</p><h2>3 bons pronostics consécutifs</h2><p>{Math.min(currentStreak, 3)} sur 3 validés. Continue ta série pour débloquer le badge “Précis”.</p></div><div className={styles.progress}><div style={{ width: `${Math.min(currentStreak / 3, 1) * 100}%` }} /><span>{Math.min(currentStreak, 3)} / 3</span></div></section><section className={styles.history}><div className={styles.historyHead}><div><p className={styles.eyebrow}>HISTORIQUE DÉTAILLÉ</p><h2>Mes paris</h2></div><div className={styles.filters}>{(["all", "won", "lost", "pending"] as Filter[]).map((item) => <button className={filter === item ? styles.active : ""} onClick={() => setFilter(item)} key={item}>{item === "all" ? "Tous" : statusLabel(item)}</button>)}</div></div>{filteredBets.length ? <div className={styles.list}>{filteredBets.map((bet) => <article className={styles.bet} key={bet.id}><div><span className={`${styles.status} ${styles[bet.status]}`}>{statusLabel(bet.status)}</span><h3>{bet.match_label.split("\n")[0]}</h3><p>{bet.selection} · {formatDate(bet.created_at)}{bet.final_score ? ` · Score ${bet.final_score}` : ""}</p></div><div className={styles.betNumbers}><strong>{bet.stake} <small>mise</small></strong><strong>{Number(bet.odds).toFixed(2)} <small>cote</small></strong></div></article>)}</div> : <div className={styles.empty}>Aucun pari dans cette catégorie.</div>}</section><button className={styles.signout} onClick={signOut}>Se déconnecter</button></div> : <p className={styles.message}>{message}</p>}</main>;
}

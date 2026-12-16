"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, hasSupabaseConfig } from "../../lib/supabase/client";
import styles from "./admin.module.css";

type User = { id: string; pseudo: string; coins: number; is_admin: boolean; created_at: string };
type AdminBet = { id: string; user_id: string; match_label: string; selection: string; stake: number; odds: number; status: string; created_at: string };
type Payload = { users: User[]; bets: AdminBet[]; stats: { users: number; admins: number; coins: number; pending: number; settled: number } };

const date = (value: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState<Payload | null>(null);
  const [message, setMessage] = useState("Chargement de la console…");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!hasSupabaseConfig()) return setMessage("Supabase doit être configuré pour ouvrir cette page.");
    createClient().auth.getSession().then(async ({ data: sessionData }) => {
      if (!sessionData.session) return router.replace("/auth");
      const response = await fetch("/api/admin", { headers: { Authorization: `Bearer ${sessionData.session.access_token}` }, cache: "no-store" });
      const payload = await response.json();
      if (response.status === 401) return router.replace("/auth");
      if (!response.ok) return setMessage(payload.message ?? "Accès refusé.");
      setData(payload); setMessage("");
    }).catch(() => setMessage("Impossible de charger la console."));
  }, [router]);

  const filteredUsers = useMemo(() => data?.users.filter((user) => user.pseudo.toLowerCase().includes(query.toLowerCase())) ?? [], [data, query]);

  async function signOut() { await createClient().auth.signOut(); router.replace("/"); }

  return <main className={styles.page}>
    <header className={styles.header}><a className={styles.brand} href="/"><span>◉</span>DAILY<b>BET</b></a><div><p className={styles.kicker}>CONSOLE PRIVÉE</p><h1>Espace administrateur</h1></div><div className={styles.actions}><a href="/">Retour à l’application</a><button onClick={signOut}>Déconnexion</button></div></header>
    {message ? <div className={styles.message}>{message}</div> : data && <>
      <section className={styles.stats}>{[["Utilisateurs", data.stats.users], ["Administrateurs", data.stats.admins], ["Coins en circulation", data.stats.coins.toLocaleString("fr-FR")], ["Paris en attente", data.stats.pending], ["Paris réglés", data.stats.settled]].map(([label, value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
      <section className={styles.grid}><div className={styles.panel}><div className={styles.panelHead}><div><p className={styles.kicker}>COMMUNAUTÉ</p><h2>Utilisateurs</h2></div><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un pseudo" /></div><div className={styles.table}>{filteredUsers.map((user) => <div className={styles.row} key={user.id}><div><strong>{user.pseudo}</strong><small>{user.is_admin ? "Administrateur" : `Inscrit le ${date(user.created_at)}`}</small></div><b>{user.coins.toLocaleString("fr-FR")} <small>coins</small></b></div>)}</div></div><div className={styles.panel}><div className={styles.panelHead}><div><p className={styles.kicker}>ACTIVITÉ</p><h2>Derniers paris</h2></div><span className={styles.count}>{data.bets.length}</span></div><div className={styles.table}>{data.bets.slice(0, 12).map((bet) => <div className={styles.row} key={bet.id}><div><strong>{bet.match_label}</strong><small>{bet.selection} · mise {bet.stake} · cote {Number(bet.odds).toFixed(2)}</small></div><span className={`${styles.status} ${styles[bet.status] ?? ""}`}>{bet.status}</span></div>)}</div></div></section>
    </>}
  </main>;
}
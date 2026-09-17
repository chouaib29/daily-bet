"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, hasSupabaseConfig } from "../../lib/supabase/client";
import styles from "../auth/auth.module.css";

type Profile = { pseudo: string; coins: number; rebound_count: number };
export default function ProfilePage() {
  const router = useRouter(); const [profile, setProfile] = useState<Profile | null>(null); const [message, setMessage] = useState("Chargement de ton profil…");
  useEffect(() => { if (!hasSupabaseConfig()) return router.replace("/auth"); const supabase = createClient(); supabase.auth.getUser().then(async ({ data }) => { if (!data.user) return router.replace("/auth"); const { data: record, error } = await supabase.from("profiles").select("pseudo,coins,rebound_count").eq("id", data.user.id).single(); if (error) setMessage(error.message); else { setProfile(record); setMessage(""); } }); }, [router]);
  async function signOut() { await createClient().auth.signOut(); router.replace("/"); router.refresh(); }
  return <main className={styles.page}><a className={styles.brand} href="/"><span>◉</span>DAILY<b>BET</b></a><section className={styles.card}>{profile ? <><p className={styles.eyebrow}>MON ESPACE</p><h1>{profile.pseudo}</h1><p className={styles.intro}>Ton compte DailyBet est prêt pour les prochains matchs.</p><p className={styles.message}>Solde actuel : {profile.coins.toLocaleString("fr-FR")} coins<br/>Rebonds utilisés : {profile.rebound_count}</p><button className={styles.submit} onClick={() => router.push("/")}>Voir les matchs</button><button className={styles.switch} onClick={signOut}>Se déconnecter</button></> : <p className={styles.message}>{message}</p>}</section></main>;
}

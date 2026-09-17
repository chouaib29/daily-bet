"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, hasSupabaseConfig } from "../../lib/supabase/client";
import styles from "./auth.module.css";

export default function AuthPage() {
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [pseudo, setPseudo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const configured = hasSupabaseConfig();
  useEffect(() => {
    if (!configured) return;
    createClient().auth.getUser().then(({ data }) => { if (data.user) router.replace("/"); });
  }, [configured, router]);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!configured) return;
    setLoading(true); setMessage("");
    const supabase = createClient();
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email, password, options: { data: { pseudo } } })
      : await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (result.error) return setMessage(result.error.message);
    if (mode === "login") return router.replace("/");
    setMessage("Compte créé : vérifie ton e-mail pour l’activer.");
  }
  return <main className={styles.page}><a className={styles.brand} href="/"><span>◉</span>DAILY<b>BET</b></a><section className={styles.card}><p className={styles.eyebrow}>COMMUNAUTÉ DAILYBET</p><h1>{mode === "signup" ? "Crée ton équipe" : "Bon retour parmi nous"}</h1><p className={styles.intro}>{mode === "signup" ? "Reçois 1 000 coins virtuels et entre dans le classement." : "Connecte-toi pour retrouver tes coins et tes pronostics."}</p>{!configured ? <p className={styles.error}>Ajoute les variables Supabase à `.env.local` avant de créer un compte.</p> : <form onSubmit={submit}>{mode === "signup" && <label>Pseudo<input required minLength={3} value={pseudo} onChange={(e) => setPseudo(e.target.value)} placeholder="ex. FootMaster" /></label>}<label>E-mail<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="toi@exemple.com" /></label><label>Mot de passe<input required minLength={6} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="6 caractères minimum" /></label><button className={styles.submit} disabled={loading}>{loading ? "Patiente…" : mode === "signup" ? "Créer mon compte" : "Se connecter"}</button></form>}<button className={styles.switch} onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setMessage(""); }}>{mode === "signup" ? "J’ai déjà un compte" : "Créer un compte"}</button>{message && <p className={styles.message}>{message}</p>}</section></main>;
}

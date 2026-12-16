import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { offersFromStoredMatch } from "../../../lib/markets";
import { createServiceClient, settlePendingBets } from "../../../lib/settlement";

const getCredentials = () => ({
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
});

// Évite de relancer un règlement global à chaque visite (par instance serveur).
const SETTLE_INTERVAL_MS = 2 * 60 * 1000;
let lastSettlement = 0;

export async function GET(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const { url, key } = getCredentials();
  if (!token || !url || !key) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });

  const userClient = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: userData } = await userClient.auth.getUser(token);
  if (!userData.user) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });

  if (Date.now() - lastSettlement > SETTLE_INTERVAL_MS) {
    lastSettlement = Date.now();
    try {
      await settlePendingBets();
    } catch {
      // Le fournisseur de scores est indisponible : on affiche l'état enregistré.
    }
  }

  const { data, error } = await userClient.from("bets").select("id,match_ref,match_label,selection,market,odds,stake,status,final_score,created_at").eq("user_id", userData.user.id).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ message: error.message }, { status: 400 });
  const { data: profile } = await userClient.from("profiles").select("coins").eq("id", userData.user.id).single();
  return NextResponse.json({ bets: data ?? [], coins: profile?.coins ?? null }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const { url, key } = getCredentials();
  if (!token || !url || !key) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });
  const { eventId, selectionKey, stake } = await request.json();
  if (typeof eventId !== "string" || typeof selectionKey !== "string" || !Number.isInteger(stake) || stake < 10) return NextResponse.json({ message: "Paramètres de pari invalides." }, { status: 400 });

  // La cote est relue côté serveur, dans le cache des matchs : le navigateur n'envoie que le match et la sélection.
  const database = createServiceClient();
  if (!database) return NextResponse.json({ message: "Supabase serveur manquant." }, { status: 503 });
  const { data: match } = await database.from("matches").select("external_id,kickoff,home_team,away_team,odds,offers").eq("external_id", eventId).gt("kickoff", new Date().toISOString()).maybeSingle();
  const offer = match ? offersFromStoredMatch(match).find((item) => item.key === selectionKey) : undefined;
  if (!match || !offer) return NextResponse.json({ message: "Cette cote n’est plus disponible. Actualise les matchs." }, { status: 409 });

  const supabase = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await supabase.rpc("place_virtual_bet", {
    p_match_ref: match.external_id,
    p_match_label: `${match.home_team} — ${match.away_team}`,
    p_market: offer.market,
    p_selection: offer.label,
    p_selection_key: offer.key,
    p_stake: stake,
    p_odds: offer.odds,
    p_kickoff: match.kickoff,
  });
  if (error) return NextResponse.json({ message: error.message }, { status: 400 });
  return NextResponse.json({ ...data, odds: offer.odds });
}

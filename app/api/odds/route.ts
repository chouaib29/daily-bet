import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getLiveOddsEvents } from "../../../lib/odds";
import { buildOffers, offersFromStoredMatch, type Offer } from "../../../lib/markets";

const REFRESH_INTERVAL_SECONDS = 43_200;
const getDatabase = () => process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

const mapMatch = (match: { external_id: string; sport_title: string | null; kickoff: string; home_team: string; away_team: string; bookmaker: string | null; odds: number[] | null; offers: Offer[] | null }) => ({
  id: match.external_id,
  league: match.sport_title ?? "Football",
  kickoff: match.kickoff,
  home: match.home_team,
  away: match.away_team,
  bookmaker: match.bookmaker ?? "Cotes disponibles",
  odds: match.odds ?? [],
  offers: offersFromStoredMatch(match),
});

async function readStoredMatches(database: ReturnType<typeof getDatabase>) {
  if (!database) throw new Error("Supabase serveur manquant");
  const { data, error } = await database.from("matches").select("external_id,sport_title,kickoff,home_team,away_team,bookmaker,odds,offers").not("external_id", "is", null).gt("kickoff", new Date().toISOString()).order("kickoff");
  if (error) throw error;
  return (data ?? []).map(mapMatch);
}

export async function GET() {
  try {
    const database = getDatabase();
    if (database) await database.rpc("cleanup_past_matches");
    const matches = await readStoredMatches(database);
    const { data: state } = database ? await database.from("odds_refresh_state").select("last_refreshed_at").eq("id", 1).maybeSingle() : { data: null };
    return NextResponse.json({ matches, configured: Boolean(database), lastUpdatedAt: state?.last_refreshed_at ?? null, refreshIntervalSeconds: REFRESH_INTERVAL_SECONDS });
  } catch {
    return NextResponse.json({ matches: [], configured: false, message: "Le cache des cotes n’est pas disponible. Configure Supabase serveur." }, { status: 503 });
  }
}

export async function POST() {
  const database = getDatabase();
  if (!database || !process.env.ODDS_API_KEY) return NextResponse.json({ message: "La mise à jour des cotes n’est pas configurée." }, { status: 503 });

  const { data: claimed, error: claimError } = await database.rpc("claim_odds_refresh", { p_min_interval_seconds: REFRESH_INTERVAL_SECONDS, p_lease_seconds: 300 });
  if (claimError) return NextResponse.json({ message: "Applique la migration 009_persist_odds_refresh.sql dans Supabase." }, { status: 503 });
  if (!claimed) {
    const matches = await readStoredMatches(database);
    const { data: state } = await database.from("odds_refresh_state").select("last_refreshed_at").eq("id", 1).maybeSingle();
    return NextResponse.json({ matches, updated: false, lastUpdatedAt: state?.last_refreshed_at ?? null, message: "Les cotes ont déjà été mises à jour récemment." });
  }

  try {
    const events = await getLiveOddsEvents(true);
    const rows = events.flatMap((event) => {
      // Toutes les cotes proposées (1X2, double chance, buts, score exact) sont figées en base à chaque mise à jour :
      // la page les affiche et /api/bets valide les paris contre ces mêmes valeurs.
      const offers = buildOffers(event);
      const odds = ["1x2:home", "1x2:draw", "1x2:away"].map((key) => offers.find((offer) => offer.key === key)?.odds);
      if (odds.some((odd) => !odd)) return [];
      const bookmaker = event.bookmakers.find((book) => book.markets.some((market) => market.key === "h2h"))?.title ?? null;
      return [{ external_id: event.id, home_team: event.home_team, away_team: event.away_team, kickoff: event.commence_time, sport_title: event.sport_title, bookmaker, odds, offers, status: "scheduled", updated_at: new Date().toISOString() }];
    });
    if (rows.length) {
      const { error } = await database.from("matches").upsert(rows, { onConflict: "external_id" });
      if (error) throw error;
    }
    await database.rpc("cleanup_past_matches");
    const refreshedAt = new Date().toISOString();
    await database.from("odds_refresh_state").update({ last_refreshed_at: refreshedAt, refreshing_until: null }).eq("id", 1);
    return NextResponse.json({ matches: await readStoredMatches(database), updated: true, lastUpdatedAt: refreshedAt });
  } catch (error) {
    console.error("Odds refresh failed", error);
    await database.from("odds_refresh_state").update({ refreshing_until: null }).eq("id", 1);
    return NextResponse.json({ message: "Impossible de mettre à jour les cotes actuellement." }, { status: 502 });
  }
}

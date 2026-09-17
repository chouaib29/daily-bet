import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getLiveOddsEvents } from "../../../lib/odds";

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });
  const { eventId, selectionIndex, stake } = await request.json();
  if (!Number.isInteger(selectionIndex) || selectionIndex < 0 || selectionIndex > 2 || !Number.isInteger(stake) || stake < 10) return NextResponse.json({ message: "Paramètres de pari invalides." }, { status: 400 });
  const event = (await getLiveOddsEvents()).find((item) => item.id === eventId);
  const market = event?.bookmakers[0]?.markets.find((item) => item.key === "h2h");
  const labels = event ? [event.home_team, "Draw", event.away_team] : [];
  const selection = labels[selectionIndex];
  const odds = market?.outcomes.find((item) => item.name === selection)?.price;
  if (!event || !selection || !odds) return NextResponse.json({ message: "Cette cote n’est plus disponible. Actualise les matchs." }, { status: 409 });
  const supabase = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await supabase.rpc("place_virtual_bet", {
    p_match_ref: event.id, p_match_label: `${event.home_team} — ${event.away_team}`, p_market: "1x2", p_selection: selection === "Draw" ? "Match nul" : selection, p_stake: stake, p_odds: odds,
  });
  if (error) return NextResponse.json({ message: error.message }, { status: 400 });
  return NextResponse.json(data);
}

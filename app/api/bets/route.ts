import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCompletedScores, getLiveOddsEvents } from "../../../lib/odds";

const getCredentials = () => ({
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
});

export async function GET(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const { url, key } = getCredentials();
  if (!token || !url || !key) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });

  const userClient = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: userData } = await userClient.auth.getUser(token);
  if (!userData.user) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceKey) {
    const serviceClient = createClient(url, serviceKey);
    try {
      const scores = await getCompletedScores();
      const { data: pendingBets } = await serviceClient.from("bets").select("id,match_ref,selection,stake,odds,status,final_score").eq("user_id", userData.user.id).or("status.eq.pending,final_score.is.null");
      for (const bet of pendingBets ?? []) {
        const result = scores.find((score) => score.id === bet.match_ref);
        if (!result?.scores) continue;
        const homeScore = result.scores.find((score) => score.name === result.home_team)?.score;
        const awayScore = result.scores.find((score) => score.name === result.away_team)?.score;
        if (homeScore === undefined || awayScore === undefined) continue;
        const winner = Number(homeScore) === Number(awayScore) ? "Match nul" : Number(homeScore) > Number(awayScore) ? result.home_team : result.away_team;
        const finalScore = `${homeScore} - ${awayScore}`;
        if (bet.status === "pending") {
          await serviceClient.rpc("settle_virtual_bet", { p_bet_id: bet.id, p_status: bet.selection === winner ? "won" : "lost", p_final_score: finalScore });
        } else if (!bet.final_score) {
          await serviceClient.from("bets").update({ final_score: finalScore }).eq("id", bet.id).is("final_score", null);
        }
      }
    } catch {
      // Keep displaying the stored pending state when the scores provider is unavailable.
    }
  }

  const { data, error } = await userClient.from("bets").select("id,match_ref,match_label,selection,market,odds,stake,status,final_score,created_at").eq("user_id", userData.user.id).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ message: error.message }, { status: 400 });
  return NextResponse.json((data ?? []).map((placedBet) => ({
    ...placedBet,
    match_label: placedBet.final_score ? `${placedBet.match_label}\nScore final : ${placedBet.final_score}` : placedBet.match_label,
  })), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const { url, key } = getCredentials();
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

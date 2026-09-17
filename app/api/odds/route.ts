import { NextResponse } from "next/server";
import { getLiveOddsEvents } from "../../../lib/odds";

// Refresh twice per day to balance fresh odds and API-credit usage.
export const revalidate = 0;
export const dynamic = "force-dynamic";


/**
 * Returns current bookmaker prices without ever exposing ODDS_API_KEY to the browser.
 * A price is stored with the bet when it is placed; it must never be recalculated later.
 */
export async function GET() {
  const apiKey = process.env.ODDS_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ matches: [], configured: false, message: "ODDS_API_KEY manquante" }, { status: 503 });
  }

  try {
    const now = Date.now();
    const matches = (await getLiveOddsEvents()).filter((event) => new Date(event.commence_time).getTime() > now).map((event) => {
      const market = event.bookmakers[0]?.markets.find((item) => item.key === "h2h");
      const outcome = (name: string) => market?.outcomes.find((item) => item.name === name)?.price;
      const home = outcome(event.home_team);
      const draw = outcome("Draw");
      const away = outcome(event.away_team);
      if (!home || !draw || !away) return null;
      return {
        id: event.id,
        league: event.sport_title,
        kickoff: event.commence_time,
        home: event.home_team,
        away: event.away_team,
        bookmaker: event.bookmakers[0].title,
        odds: [home, draw, away],
      };
    }).filter(Boolean);

    return NextResponse.json({ matches, configured: true }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ matches: [], configured: true, message: "Impossible de récupérer les cotes actuellement." }, { status: 502 });
  }
}

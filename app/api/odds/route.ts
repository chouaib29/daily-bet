import { NextResponse } from "next/server";
import { getLiveOddsEvents } from "../../../lib/odds";
import { buildOffers } from "../../../lib/markets";

export const revalidate = 0;
export const dynamic = "force-dynamic";

/**
 * Returns current bookmaker prices without ever exposing ODDS_API_KEY to the browser.
 * A price is stored with the bet when it is placed; it must never be recalculated later.
 */
export async function GET() {
  if (!process.env.ODDS_API_KEY) {
    return NextResponse.json({ matches: [], configured: false, message: "ODDS_API_KEY manquante" }, { status: 503 });
  }

  try {
    const now = Date.now();
    const matches = (await getLiveOddsEvents()).filter((event) => new Date(event.commence_time).getTime() > now).map((event) => {
      const offers = buildOffers(event);
      if (offers.length === 0) return null;
      return {
        id: event.id,
        league: event.sport_title,
        kickoff: event.commence_time,
        home: event.home_team,
        away: event.away_team,
        bookmaker: event.bookmakers.find((book) => book.markets.some((market) => market.key === "h2h"))?.title ?? "",
        offers,
      };
    }).filter(Boolean);

    return NextResponse.json({ matches, configured: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ matches: [], configured: true, message: "Impossible de récupérer les cotes actuellement." }, { status: 502 });
  }
}

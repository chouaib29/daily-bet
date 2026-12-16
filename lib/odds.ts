export type OddsOutcome = { name: string; price: number; point?: number };
export type OddsEvent = {
  id: string; sport_title: string; commence_time: string; home_team: string; away_team: string;
  bookmakers: { title: string; markets: { key: string; outcomes: OddsOutcome[] }[] }[];
};
export type ScoreEvent = {
  id: string; home_team: string; away_team: string; completed: boolean;
  scores: { name: string; score: string }[] | null;
};

export const SCORES_WINDOW_DAYS = 3;
const SPORTS = ["soccer_epl", "soccer_france_ligue_one", "soccer_spain_la_liga", "soccer_italy_serie_a", "soccer_germany_bundesliga", "soccer_uefa_champs_league"];

export async function getLiveOddsEvents() {
  const apiKey = process.env.ODDS_API_KEY;
  if (!apiKey) throw new Error("ODDS_API_KEY manquante");
  const lists = await Promise.all(SPORTS.map(async (sport) => {
    const url = new URL(`https://api.the-odds-api.com/v4/sports/${sport}/odds`);
    url.searchParams.set("apiKey", apiKey); url.searchParams.set("regions", "eu"); url.searchParams.set("markets", "h2h,totals"); url.searchParams.set("oddsFormat", "decimal");
    const response = await fetch(url, { next: { revalidate: 43_200 } });
    if (!response.ok) return [] as OddsEvent[];
    return response.json() as Promise<OddsEvent[]>;
  }));
  const now = Date.now();
  return lists.flat().filter((event) => new Date(event.commence_time).getTime() > now);
}

export async function getCompletedScores() {
  const apiKey = process.env.ODDS_API_KEY;
  if (!apiKey) throw new Error("ODDS_API_KEY manquante");
  const lists = await Promise.all(SPORTS.map(async (sport) => {
    const url = new URL(`https://api.the-odds-api.com/v4/sports/${sport}/scores`);
    url.searchParams.set("apiKey", apiKey); url.searchParams.set("daysFrom", "3");
    // Les scores sont partagés entre tous les règlements pendant 10 minutes pour économiser les crédits API.
    const response = await fetch(url, { next: { revalidate: 600 } });
    if (!response.ok) return [] as ScoreEvent[];
    return response.json() as Promise<ScoreEvent[]>;
  }));
  return lists.flat().filter((event) => event.completed && event.scores?.length === 2);
}

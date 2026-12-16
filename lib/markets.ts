import type { OddsEvent } from "./odds";

export type MarketKey = "1x2" | "double_chance" | "over_under" | "score_exact";
export type Offer = { key: string; market: MarketKey; label: string; short: string; odds: number };

export const MARKET_LABELS: Record<MarketKey, string> = {
  "1x2": "Résultat du match",
  double_chance: "Double chance",
  over_under: "Nombre de buts",
  score_exact: "Score exact",
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const MAX_GOALS = 10;
const SCORE_MARGIN = 1.15; // marge appliquée aux cotes de score exact calculées
const EXACT_SCORES = Array.from({ length: 4 }, (_, home) => Array.from({ length: 4 }, (_, away) => [home, away] as const)).flat();

function poisson(lambda: number, goals: number) {
  let factorial = 1;
  for (let index = 2; index <= goals; index += 1) factorial *= index;
  return (Math.exp(-lambda) * lambda ** goals) / factorial;
}

function scoreGrid(homeLambda: number, awayLambda: number) {
  const home = Array.from({ length: MAX_GOALS + 1 }, (_, goals) => poisson(homeLambda, goals));
  const away = Array.from({ length: MAX_GOALS + 1 }, (_, goals) => poisson(awayLambda, goals));
  return home.map((homeProbability) => away.map((awayProbability) => homeProbability * awayProbability));
}

function bisect(target: number, low: number, high: number, evaluate: (value: number) => number) {
  for (let step = 0; step < 60; step += 1) {
    const middle = (low + high) / 2;
    if (evaluate(middle) < target) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/**
 * Estime les buts attendus de chaque équipe à partir des cotes 1X2 (et du plus/moins 2,5 s'il existe),
 * pour proposer des cotes de score exact cohérentes avec le marché.
 */
function expectedGoals(homeWin: number, awayWin: number, over25: number | null) {
  const totalLambda = over25 === null ? 2.6 : bisect(over25, 0.3, 7, (lambda) => 1 - poisson(lambda, 0) - poisson(lambda, 1) - poisson(lambda, 2));
  const share = bisect(homeWin - awayWin, 0.03, 0.97, (value) => {
    const grid = scoreGrid(totalLambda * value, totalLambda * (1 - value));
    let difference = 0;
    grid.forEach((row, home) => row.forEach((probability, away) => { if (home > away) difference += probability; else if (away > home) difference -= probability; }));
    return difference;
  });
  return [totalLambda * share, totalLambda * (1 - share)] as const;
}

/** Toutes les cotes proposées pour un match. Le serveur les recalcule à chaque pari : le navigateur n'en fixe aucune. */
export function buildOffers(event: OddsEvent): Offer[] {
  const h2hBook = event.bookmakers.find((book) => book.markets.some((market) => market.key === "h2h"));
  const h2h = h2hBook?.markets.find((market) => market.key === "h2h");
  const price = (name: string) => h2h?.outcomes.find((outcome) => outcome.name === name)?.price;
  const home = price(event.home_team);
  const draw = price("Draw");
  const away = price(event.away_team);
  if (!home || !draw || !away) return [];

  const offers: Offer[] = [
    { key: "1x2:home", market: "1x2", label: event.home_team, short: "1", odds: home },
    { key: "1x2:draw", market: "1x2", label: "Match nul", short: "N", odds: draw },
    { key: "1x2:away", market: "1x2", label: event.away_team, short: "2", odds: away },
  ];

  // Double chance : deux issues couvertes, la cote se déduit des cotes 1X2 (la marge du bookmaker est conservée).
  const combine = (first: number, second: number) => round2(1 / (1 / first + 1 / second));
  for (const [code, label, odds] of [
    ["1X", `${event.home_team} ou nul`, combine(home, draw)],
    ["12", `${event.home_team} ou ${event.away_team}`, combine(home, away)],
    ["X2", `Nul ou ${event.away_team}`, combine(draw, away)],
  ] as const) {
    if (odds > 1) offers.push({ key: `double_chance:${code}`, market: "double_chance", label, short: code, odds });
  }

  // Plus / moins de 2,5 buts : cotes réelles du marché "totals".
  let over25: number | null = null;
  for (const book of event.bookmakers) {
    const totals = book.markets.find((market) => market.key === "totals");
    const over = totals?.outcomes.find((outcome) => outcome.name === "Over" && outcome.point === 2.5)?.price;
    const under = totals?.outcomes.find((outcome) => outcome.name === "Under" && outcome.point === 2.5)?.price;
    if (over && under) {
      offers.push({ key: "over_under:over:2.5", market: "over_under", label: "Plus de 2,5 buts", short: "+2,5", odds: over });
      offers.push({ key: "over_under:under:2.5", market: "over_under", label: "Moins de 2,5 buts", short: "-2,5", odds: under });
      over25 = (1 / over) / (1 / over + 1 / under);
      break;
    }
  }

  // Score exact : probabilités d'un modèle de Poisson calé sur les cotes du marché.
  const margin = 1 / home + 1 / draw + 1 / away;
  const [homeLambda, awayLambda] = expectedGoals(1 / home / margin, 1 / away / margin, over25);
  const grid = scoreGrid(homeLambda, awayLambda);
  for (const [homeGoals, awayGoals] of EXACT_SCORES) {
    const odds = round2(Math.min(150, Math.max(1.5, 1 / (grid[homeGoals][awayGoals] * SCORE_MARGIN))));
    offers.push({ key: `score_exact:${homeGoals}-${awayGoals}`, market: "score_exact", label: `${homeGoals} - ${awayGoals}`, short: `${homeGoals}-${awayGoals}`, odds });
  }
  return offers;
}

/** true = gagné, false = perdu, null = sélection inconnue. */
export function isWinningSelection(selectionKey: string, homeGoals: number, awayGoals: number): boolean | null {
  const outcome = homeGoals > awayGoals ? "1" : homeGoals < awayGoals ? "2" : "X";
  const [market, value, point] = selectionKey.split(":");
  if (market === "1x2") return ({ home: "1", draw: "X", away: "2" } as Record<string, string>)[value] === outcome;
  if (market === "double_chance") return ["1X", "12", "X2"].includes(value) ? value.includes(outcome) : null;
  if (market === "over_under") {
    const line = Number(point);
    if (!Number.isFinite(line)) return null;
    if (value === "over") return homeGoals + awayGoals > line;
    if (value === "under") return homeGoals + awayGoals < line;
    return null;
  }
  if (market === "score_exact") {
    const [home, away] = value.split("-").map(Number);
    return home === homeGoals && away === awayGoals;
  }
  return null;
}

type StoredMatch = { home_team: string; away_team: string; odds: number[] | null; offers: Offer[] | null };

/** Cotes d'un match enregistré dans Supabase. Les matchs mis en cache avant l'ajout des nouveaux marchés n'ont que le 1X2. */
export function offersFromStoredMatch(match: StoredMatch): Offer[] {
  if (Array.isArray(match.offers) && match.offers.length) return match.offers;
  const [home, draw, away] = match.odds ?? [];
  if (!home || !draw || !away) return [];
  return [
    { key: "1x2:home", market: "1x2", label: match.home_team, short: "1", odds: Number(home) },
    { key: "1x2:draw", market: "1x2", label: "Match nul", short: "N", odds: Number(draw) },
    { key: "1x2:away", market: "1x2", label: match.away_team, short: "2", odds: Number(away) },
  ];
}

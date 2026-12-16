import { createClient } from "@supabase/supabase-js";
import { getCompletedScores, SCORES_WINDOW_DAYS } from "./odds";
import { isWinningSelection } from "./markets";

type BetRow = { id: string; match_ref: string; market: string; selection: string; selection_key: string | null; status: string; final_score: string | null; kickoff: string | null; created_at: string };
export type SettlementReport = { checked: number; won: number; lost: number; voided: number; errors: number };

const DAY = 24 * 60 * 60 * 1000;
// Anciens paris sans date de coup d'envoi : remboursés s'ils restent sans résultat aussi longtemps.
const LEGACY_VOID_AFTER_DAYS = 45;

export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && serviceKey ? createClient(url, serviceKey) : null;
}

/** Paris placés avant l'ajout de selection_key : seul le 1X2 existait, la sélection est le nom de l'équipe ou "Match nul". */
function legacyKey(bet: BetRow, homeTeam: string, awayTeam: string) {
  if (bet.market !== "1x2") return null;
  if (bet.selection === "Match nul") return "1x2:draw";
  if (bet.selection === homeTeam) return "1x2:home";
  if (bet.selection === awayTeam) return "1x2:away";
  return null;
}

/**
 * Règle les paris en attente de TOUS les joueurs (et pas seulement de celui qui consulte ses paris).
 * À appeler depuis une tâche planifiée (/api/settle) ; GET /api/bets l'appelle aussi au passage.
 * Les fonctions SQL sont idempotentes : deux règlements simultanés ne créditent jamais deux fois.
 */
export async function settlePendingBets(): Promise<SettlementReport> {
  const report: SettlementReport = { checked: 0, won: 0, lost: 0, voided: 0, errors: 0 };
  const supabase = createServiceClient();
  if (!supabase) return report;

  const { data, error } = await supabase
    .from("bets")
    .select("id,match_ref,market,selection,selection_key,status,final_score,kickoff,created_at")
    .or("status.eq.pending,and(status.in.(won,lost),final_score.is.null)")
    .limit(1000);
  if (error) throw new Error(error.message);
  const bets = (data ?? []) as BetRow[];
  if (bets.length === 0) return report;

  const scores = await getCompletedScores();
  const now = Date.now();
  for (const bet of bets) {
    report.checked += 1;
    const result = scores.find((score) => score.id === bet.match_ref);
    const homeScore = result?.scores?.find((score) => score.name === result.home_team)?.score;
    const awayScore = result?.scores?.find((score) => score.name === result.away_team)?.score;

    if (!result || homeScore === undefined || awayScore === undefined) {
      // Plus de résultat disponible (match reporté, annulé ou trop ancien) : on rembourse la mise.
      const expired = bet.kickoff
        ? new Date(bet.kickoff).getTime() < now - SCORES_WINDOW_DAYS * DAY
        : new Date(bet.created_at).getTime() < now - LEGACY_VOID_AFTER_DAYS * DAY;
      if (bet.status === "pending" && expired) {
        const { error: voidError } = await supabase.rpc("settle_virtual_bet", { p_bet_id: bet.id, p_status: "void", p_final_score: null });
        if (voidError) report.errors += 1; else report.voided += 1;
      }
      continue;
    }

    const finalScore = `${homeScore} - ${awayScore}`;
    if (bet.status !== "pending") {
      await supabase.from("bets").update({ final_score: finalScore }).eq("id", bet.id).is("final_score", null);
      continue;
    }
    const key = bet.selection_key ?? legacyKey(bet, result.home_team, result.away_team);
    const won = key ? isWinningSelection(key, Number(homeScore), Number(awayScore)) : null;
    if (won === null) { report.errors += 1; continue; }
    const { error: settleError } = await supabase.rpc("settle_virtual_bet", { p_bet_id: bet.id, p_status: won ? "won" : "lost", p_final_score: finalScore });
    if (settleError) report.errors += 1; else if (won) report.won += 1; else report.lost += 1;
  }
  return report;
}

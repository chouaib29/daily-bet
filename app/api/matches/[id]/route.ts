import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

type ApiResponse<T> = { response?: T[] };
type Team = { team?: { id: number; name: string } };
type Fixture = { fixture?: { id: number; date: string }; teams?: { home?: { name?: string; winner?: boolean | null }; away?: { name?: string; winner?: boolean | null } }; goals?: { home?: number | null; away?: number | null } };
const leagueIds: Record<string, number> = { epl: 39, "france ligue 1": 61, la_liga: 140, "uefa champions": 2 };
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
async function football<T>(path: string, key: string) { const response = await fetch(`https://v3.football.api-sports.io${path}`, { headers: { "x-apisports-key": key }, next: { revalidate: 86_400 } }); if (!response.ok) throw new Error("API-Football indisponible"); return (await response.json()) as ApiResponse<T>; }
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL; const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ message: "Supabase serveur manquant." }, { status: 503 });
  const database = createClient(url, serviceKey); const { data: match, error } = await database.from("matches").select("external_id,sport_title,kickoff,home_team,away_team,bookmaker,odds").eq("external_id", id).single();
  if (error || !match) return NextResponse.json({ message: "Match introuvable dans le cache." }, { status: 404 });
  const payload: { form: Fixture[]; standings: unknown[]; h2h: Fixture[] } = { form: [], standings: [], h2h: [] }; const key = process.env.API_FOOTBALL_KEY || process.env.FOOTBALL_DATA_API_KEY;
  if (key) try {
    const [homeSearch, awaySearch] = await Promise.all([football<Team>(`/teams?search=${encodeURIComponent(match.home_team)}`, key), football<Team>(`/teams?search=${encodeURIComponent(match.away_team)}`, key)]);
    const home = homeSearch.response?.find((team) => normalize(team.team?.name ?? "") === normalize(match.home_team))?.team ?? homeSearch.response?.[0]?.team; const away = awaySearch.response?.find((team) => normalize(team.team?.name ?? "") === normalize(match.away_team))?.team ?? awaySearch.response?.[0]?.team;
    if (home?.id && away?.id) {
      const leagueKey = Object.keys(leagueIds).find((item) => normalize(match.sport_title ?? "").includes(normalize(item))); const season = new Date(match.kickoff).getUTCFullYear();
      const [homeForm, awayForm, h2h] = await Promise.all([football<Fixture>(`/fixtures?team=${home.id}&last=5`, key), football<Fixture>(`/fixtures?team=${away.id}&last=5`, key), football<Fixture>(`/fixtures/headtohead?h2h=${home.id}-${away.id}&last=5`, key)]);
      payload.form = [...(homeForm.response ?? []), ...(awayForm.response ?? [])].sort((left, right) => new Date(right.fixture?.date ?? 0).getTime() - new Date(left.fixture?.date ?? 0).getTime()).slice(0, 8); payload.h2h = h2h.response ?? [];
      if (leagueKey) { const standings = await football<unknown>(`/standings?league=${leagueIds[leagueKey]}&season=${season}`, key); payload.standings = standings.response ?? []; }
    }
  } catch { /* Keep cached match data when enrichment is unavailable. */ }
  return NextResponse.json({ match, ...payload }, { headers: { "Cache-Control": "public, max-age=3600" } });
}

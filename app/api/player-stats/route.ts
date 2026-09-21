import { NextRequest, NextResponse } from "next/server";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

type ApiTeam = { team?: { id: number; name: string } };
type ApiPlayer = {
  player?: { id: number; name: string; photo?: string };
  statistics?: { games?: { appearances?: number; minutes?: number; rating?: string }; goals?: { total?: number; assists?: number }; shots?: { total?: number; on?: number }; cards?: { yellow?: number; red?: number } }[];
};

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function apiFootball<T>(path: string, apiKey: string) {
  const response = await fetch(`https://v3.football.api-sports.io${path}`, {
    headers: { "x-apisports-key": apiKey },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("API-Football indisponible");
  return (await response.json()) as { response?: T[] };
}

async function findTeam(name: string, apiKey: string) {
  const result = await apiFootball<ApiTeam>(`/teams?search=${encodeURIComponent(name)}`, apiKey);
  return result.response?.find((item) => normalize(item.team?.name ?? "") === normalize(name))?.team ?? result.response?.[0]?.team;
}

async function getTeamStats(team: { id: number; name: string }, season: number, apiKey: string) {
  const result = await apiFootball<ApiPlayer>(`/players?team=${team.id}&season=${season}&page=1`, apiKey);
  return (result.response ?? []).map((entry) => {
    const stats = entry.statistics?.[0];
    return {
      id: entry.player?.id,
      name: entry.player?.name,
      photo: entry.player?.photo,
      appearances: stats?.games?.appearances ?? 0,
      minutes: stats?.games?.minutes ?? 0,
      rating: Number(stats?.games?.rating ?? 0),
      goals: stats?.goals?.total ?? 0,
      assists: stats?.goals?.assists ?? 0,
      shots: stats?.shots?.on ?? 0,
      yellow: stats?.cards?.yellow ?? 0,
      red: stats?.cards?.red ?? 0,
    };
  }).filter((player) => player.name).sort((left, right) => (right.rating || 0) - (left.rating || 0)).slice(0, 8);
}

async function waitForSharedCache(supabase: SupabaseClient<any>, cacheKey: string) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const { data } = await supabase.from("player_stats_cache").select("payload").eq("cache_key", cacheKey).not("payload", "is", null).gt("expires_at", new Date().toISOString()).maybeSingle();
    const payload = (data as { payload?: unknown } | null)?.payload;
    if (payload) return payload;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

export async function GET(request: NextRequest) {
  const apiKey = process.env.API_FOOTBALL_KEY || process.env.FOOTBALL_DATA_API_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const home = request.nextUrl.searchParams.get("home");
  const away = request.nextUrl.searchParams.get("away");
  const kickoff = request.nextUrl.searchParams.get("kickoff");
  if (!apiKey) return NextResponse.json({ message: "Ajoute API_FOOTBALL_KEY dans .env.local." }, { status: 503 });
  if (!home || !away || !kickoff) return NextResponse.json({ message: "Match incomplet." }, { status: 400 });

  const season = new Date(kickoff).getUTCFullYear();
  const cacheKey = `${normalize(home)}-${normalize(away)}-${season}`;
  const supabase = url && serviceKey ? createClient(url, serviceKey) : null;
  if (supabase) {
    const { data: cached } = await supabase.from("player_stats_cache").select("payload").eq("cache_key", cacheKey).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (cached?.payload) return NextResponse.json(cached.payload, { headers: { "Cache-Control": "public, max-age=3600" } });

    const { data: claimed, error: claimError } = await supabase.rpc("claim_player_stats_cache", { p_cache_key: cacheKey, p_lease_seconds: 60 });
    if (claimError) return NextResponse.json({ message: "Le cache des statistiques n'est pas disponible." }, { status: 503 });
    if (!claimed) {
      const sharedPayload = await waitForSharedCache(supabase, cacheKey);
      if (sharedPayload) return NextResponse.json(sharedPayload, { headers: { "Cache-Control": "public, max-age=3600" } });
      return NextResponse.json({ message: "Les statistiques sont en cours de préparation. Réessaie dans quelques secondes." }, { status: 202 });
    }
  }

  try {
    const [homeTeam, awayTeam] = await Promise.all([findTeam(home, apiKey), findTeam(away, apiKey)]);
    if (!homeTeam || !awayTeam) return NextResponse.json({ message: "Équipe introuvable dans API-Football." }, { status: 404 });
    const [homePlayers, awayPlayers] = await Promise.all([getTeamStats(homeTeam, season, apiKey), getTeamStats(awayTeam, season, apiKey)]);
    const payload = { season, home: { name: homeTeam.name, players: homePlayers }, away: { name: awayTeam.name, players: awayPlayers } };
    if (supabase) await supabase.from("player_stats_cache").upsert({ cache_key: cacheKey, payload, expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), fetching_until: null });
    return NextResponse.json(payload, { headers: { "Cache-Control": "public, max-age=3600" } });
  } catch {
    return NextResponse.json({ message: "Impossible de récupérer les statistiques des joueurs." }, { status: 502 });
  }
}
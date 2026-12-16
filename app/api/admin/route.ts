import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const getCredentials = () => ({
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
});

export async function GET(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const { url, key, serviceKey } = getCredentials();
  if (!token || !url || !key || !serviceKey) return NextResponse.json({ message: "Accès administrateur indisponible." }, { status: 401 });

  const userClient = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: userData } = await userClient.auth.getUser(token);
  if (!userData.user) return NextResponse.json({ message: "Session invalide." }, { status: 401 });

  const adminClient = createClient(url, serviceKey);
  const { data: admin } = await adminClient.from("profiles").select("is_admin").eq("id", userData.user.id).single();
  if (!admin?.is_admin) return NextResponse.json({ message: "Accès administrateur refusé." }, { status: 403 });

  const [{ data: profiles, error: profilesError }, { data: bets, error: betsError }] = await Promise.all([
    adminClient.from("profiles").select("id,pseudo,coins,is_admin,created_at").order("created_at", { ascending: false }),
    adminClient.from("bets").select("id,user_id,match_label,selection,stake,odds,status,created_at").order("created_at", { ascending: false }).limit(100),
  ]);
  if (profilesError || betsError) return NextResponse.json({ message: "Impossible de charger les données administrateur." }, { status: 500 });

  const users = profiles ?? [];
  const allBets = bets ?? [];
  return NextResponse.json({
    users,
    bets: allBets,
    stats: {
      users: users.length,
      admins: users.filter((profile) => profile.is_admin).length,
      coins: users.reduce((total, profile) => total + profile.coins, 0),
      pending: allBets.filter((bet) => bet.status === "pending").length,
      settled: allBets.filter((bet) => bet.status !== "pending").length,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
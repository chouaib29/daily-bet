import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const ACTIONS = { daily: "claim_daily_bonus", rebound: "claim_rebound" } as const;

/** Bonus quotidien et rebond : le solde est toujours modifié par une fonction SQL, jamais par le navigateur. */
export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return NextResponse.json({ message: "Session Supabase invalide." }, { status: 401 });
  const { action } = await request.json().catch(() => ({ action: null }));
  const rpc = ACTIONS[action as keyof typeof ACTIONS];
  if (!rpc) return NextResponse.json({ message: "Action inconnue." }, { status: 400 });
  const supabase = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await supabase.rpc(rpc);
  if (error) return NextResponse.json({ message: error.message }, { status: 409 });
  return NextResponse.json(data);
}

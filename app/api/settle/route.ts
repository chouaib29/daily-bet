import { NextRequest, NextResponse } from "next/server";
import { settlePendingBets } from "../../../lib/settlement";

export const dynamic = "force-dynamic";

/**
 * Règlement planifié de tous les paris en attente.
 * Vercel Cron envoie automatiquement "Authorization: Bearer <CRON_SECRET>" (voir vercel.json).
 * Tout autre planificateur peut appeler cette route avec le même en-tête.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ message: "Non autorisé." }, { status: 401 });
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ message: "SUPABASE_SERVICE_ROLE_KEY manquante." }, { status: 503 });
  }
  try {
    return NextResponse.json(await settlePendingBets(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Règlement impossible." }, { status: 502 });
  }
}

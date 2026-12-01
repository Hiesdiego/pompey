import { JACKPOT } from "@tickr/shared/jackpot";
import { getSupabase } from "@/lib/supabaseServer";
import { campaignScope, CAMPAIGN_ROUND_COLUMNS } from "@/lib/jackpotServer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  const db = getSupabase();
  if (!db) return Response.json({ error: "Campaign is temporarily unavailable." }, { status: 503, headers });
  try {
    const { data, error } = await db.from("jackpot_rounds").select(CAMPAIGN_ROUND_COLUMNS).eq("scope", campaignScope()).order("window_start");
    if (error) throw error;
    return Response.json({ campaign: JACKPOT, rounds: data ?? [], serverNow: new Date().toISOString() }, { headers });
  } catch (error) {
    console.error("[campaign] round query failed", error);
    return Response.json({ error: "Campaign is temporarily unavailable. Please try again." }, { status: 503, headers });
  }
}

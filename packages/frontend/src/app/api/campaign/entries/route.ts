import { jackpotWindows, validJackpotPicks } from "@tickr/shared/jackpot";
import { isAddress } from "viem";
import { getSupabase } from "@/lib/supabaseServer";
import { requireLinkedWallet, requirePrivyUser } from "@/lib/privyServer";
import { campaignScope, CAMPAIGN_PRIVATE_HEADERS as headers, CAMPAIGN_ENTRY_COLUMNS, CAMPAIGN_ROUND_COLUMNS } from "@/lib/jackpotServer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requirePrivyUser(req);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status, headers });
  const db = getSupabase();
  if (!db) return Response.json({ error: "Campaign is temporarily unavailable." }, { status: 503, headers });
  const before = new URL(req.url).searchParams.get("before");
  if (before && !Number.isFinite(Date.parse(before))) return Response.json({ error: "Invalid history cursor." }, { status: 400, headers });
  try {
    let query = db.from("jackpot_entries").select(`${CAMPAIGN_ENTRY_COLUMNS},round:jackpot_rounds!inner(${CAMPAIGN_ROUND_COLUMNS})`)
      .eq("scope", campaignScope()).eq("user_id", auth.userId).order("window_start", { ascending: false }).limit(21);
    if (before) query = query.lt("window_start", new Date(before).toISOString());
    const { data, error } = await query;
    if (error) throw error;
    const items = (data ?? []).slice(0, 20);
    return Response.json({ items, nextCursor: (data?.length ?? 0) > 20 ? items[items.length - 1].window_start : null }, { headers });
  } catch (error) {
    console.error("[campaign] history query failed", error);
    return Response.json({ error: "Could not load your jackpot history. Please try again." }, { status: 503, headers });
  }
}

export async function PUT(req: Request) {
  let body: Record<string, unknown>;
  try {
    const raw: unknown = await req.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid_body");
    body = raw as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid entry." }, { status: 400, headers });
  }
  if (typeof body.walletAddress !== "string" || !isAddress(body.walletAddress) ||
    typeof body.windowStart !== "string" || !jackpotWindows().some((w) => Date.parse(w.start) === Date.parse(body.windowStart as string)) ||
    !validJackpotPicks(body.picks)) {
    return Response.json({ error: "Choose home, draw or away for all seven fixtures." }, { status: 400, headers });
  }
  const wallet = body.walletAddress.toLowerCase();
  const auth = await requireLinkedWallet(req, wallet);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status, headers });
  const db = getSupabase();
  if (!db) return Response.json({ error: "Campaign is temporarily unavailable." }, { status: 503, headers });
  try {
    const { data, error } = await db.rpc("save_jackpot_entry", {
      p_scope: campaignScope(), p_window_start: new Date(body.windowStart).toISOString(),
      p_user_id: auth.userId, p_wallet: wallet, p_picks: body.picks,
    });
    if (error) {
      if (error.message.includes("round_closed")) return Response.json({ error: "This round has closed. Only picks saved before the deadline are entered." }, { status: 409, headers });
      if (error.message.includes("round_not_found")) return Response.json({ error: "This jackpot round is not available." }, { status: 404, headers });
      throw error;
    }
    // PostgREST can serialize a composite return as an object or a single row.
    const entry = Array.isArray(data) ? data[0] : data;
    if (!entry || !validJackpotPicks(entry.picks)) throw new Error("Invalid saved entry response");
    return Response.json({ entry }, { headers });
  } catch (error) {
    console.error("[campaign] save failed", error);
    return Response.json({ error: "Could not save your entry. Please try again." }, { status: 503, headers });
  }
}

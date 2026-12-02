import { dbOr503 } from "../_shared";
import { requireLinkedWallet } from "@/lib/privyServer";
import { ACTIVE_CHAIN_ID } from "@/lib/contracts";
import { buildYearWrap, wrapCutoff, wrapIsVisible, WRAP, type WrapStake } from "@/lib/yearWrap";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
  const now = Date.now();
  const preview = process.env.NODE_ENV !== "production" && process.env.WRAP_PREVIEW === "true";
  if (!wrapIsVisible(now) && !preview) return Response.json({ error: "wrap_unavailable" }, { status: 404, headers });
  const wallet = new URL(req.url).searchParams.get("walletAddress")?.toLowerCase() ?? "";
  if (!/^0x[0-9a-f]{40}$/.test(wallet)) return Response.json({ error: "wallet_required" }, { status: 400, headers });
  const auth = await requireLinkedWallet(req, wallet);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status, headers });
  const r = dbOr503();
  if ("response" in r) return r.response;
  const rows: WrapStake[] = [];
  // All indexed seasons, with a fixed cutoff for the entire paginated read.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await r.db.from("stakes")
      .select("season_id,market_id,template_id,outcome,block_timestamp,markets!inner(state,winner_bitmap,resolved_at)")
      .eq("chain_id", ACTIVE_CHAIN_ID).eq("staker", wallet)
      .gte("block_timestamp", WRAP.startsAt).lt("block_timestamp", wrapCutoff(now))
      .order("id", { ascending: true }).range(offset, offset + 499);
    if (error) {
      console.error("[wrap] query failed:", error.message);
      return Response.json({ error: "query_failed" }, { status: 500, headers });
    }
    const page = (data ?? []) as unknown as WrapStake[];
    rows.push(...page);
    if (page.length < 500) break;
  }
  return Response.json(buildYearWrap(rows, now), { headers });
}

import { isAddress } from "viem";
import { dbOr503 } from "../_shared";
import { requireLinkedWallet } from "@/lib/privyServer";
import { ACTIVE_CHAIN_ID } from "@/lib/contracts";
import { calculateLeaguePerformance, type PerformanceStake, type PerformanceResult, type PerformanceClaim } from "@/lib/performanceMetrics";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.toLowerCase() ?? "";
  if (!isAddress(wallet)) return Response.json({ error: "Invalid wallet." }, { status: 400 });
  const auth = await requireLinkedWallet(req, wallet);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  const db = dbOr503(); if ("response" in db) return db.response;
  try {
    const read = async (table: string, walletFilter: boolean) => {
      const rows: unknown[] = [];
      for (let offset = 0; ; offset += 500) {
        let query = db.db.from(table).select("*").eq("chain_id", ACTIVE_CHAIN_ID);
        if (walletFilter) query = query.eq("wallet", wallet);
        if (table === "performance_stakes") query = query.order("tx_hash").order("log_index");
        const { data, error } = await query.order("contract_address").order("season_id").order("market_id").range(offset, offset + 499);
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 500) break;
      }
      return rows;
    };
    const [stakes, results, claims, watermark] = await Promise.all([
      read("performance_stakes", true), read("performance_results", false), read("performance_claims", true),
      db.db.from("performance_watermarks").select("last_block,target_block,updated_at").eq("chain_id", ACTIVE_CHAIN_ID),
    ]);
    if (watermark.error) throw watermark.error;
    const caughtUp = Boolean(watermark.data?.length) && watermark.data!.every((w) => BigInt(w.target_block) - BigInt(w.last_block) <= 1000n);
    const asOf = watermark.data?.map((w) => w.updated_at as string).sort()[0] ?? null;
    return Response.json({ ...calculateLeaguePerformance(stakes as PerformanceStake[], results as PerformanceResult[], claims as PerformanceClaim[]), caughtUp, asOf }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return Response.json({ error: "Cross-league performance is temporarily unavailable." }, { status: 503 }); }
}

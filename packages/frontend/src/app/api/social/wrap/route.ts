import { randomUUID } from "node:crypto";
import { dbOr503 } from "../_shared";
import { requireLinkedWallet } from "@/lib/privyServer";
import { ACTIVE_CHAIN_ID, ACTIVE_CHAIN_NAME } from "@/lib/contracts";
import { wrapCutoff, wrapIsVisible, WRAP } from "@/lib/yearWrap";
import { calculateRecap, RECAP_VERSION, type RecapData, type RecapStake, type RecapResult, type RecapSource } from "@/lib/recapMetrics";
import { recapSources } from "@/lib/yearWrapSources";
import { enrichRecap, recapProfileTeams } from "@/lib/recapMetadataServer";
import { sourceReadiness, reusableSnapshot, recapCalculationTime } from "@/lib/recapPolicy";
import { recapIdentity, recapRanking } from "@/lib/recapIdentity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const requests = new Map<string, { start: number; count: number }>();

export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
  const now = Date.now();
  const preview = process.env.NODE_ENV !== "production" && process.env.WRAP_PREVIEW === "true";
  if (!wrapIsVisible(now) && !preview) return Response.json({ error: "wrap_unavailable" }, { status: 404, headers });
  const wallet = new URL(req.url).searchParams.get("walletAddress")?.toLowerCase() ?? "";
  if (!/^0x[0-9a-f]{40}$/.test(wallet)) return Response.json({ error: "wallet_required" }, { status: 400, headers });
  const auth = await requireLinkedWallet(req, wallet);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status, headers });
  for (const [key, value] of requests) if (now - value.start >= 60_000) requests.delete(key);
  const count = requests.get(wallet) ?? { start: now, count: 0 };
  if (++count.count > 10) return Response.json({ error: "Please wait a minute before refreshing." }, { status: 429, headers: { ...headers, "Retry-After": "60" } });
  requests.set(wallet, count);
  const r = dbOr503();
  if ("response" in r) return Response.json({ error: "Recap storage is unavailable." }, { status: 503, headers });
  const db = r.db;
  try {
    const { data: cached, error: cacheError } = await db.from("year_wrap_snapshots").select("payload,edition,created_at")
      .eq("chain_id", ACTIVE_CHAIN_ID).eq("wallet", wallet).eq("year", WRAP.year).eq("version", RECAP_VERSION)
      .order("edition", { ascending: true }).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (cacheError) throw cacheError;
    if (cached && reusableSnapshot(cached.payload as RecapData, cached.created_at, now)) return Response.json(cached.payload, { headers });
    const expected = recapSources();
    const { data: marks, error: marksError } = await db.from("performance_watermarks").select("contract_address,history_complete,scanned_through,updated_at,last_block,target_block").eq("chain_id", ACTIVE_CHAIN_ID);
    if (marksError) throw marksError;
    const sources: RecapSource[] = expected.map((source) => {
      const mark = marks?.find((m) => m.contract_address.toLowerCase() === source.address);
      const asOf = (mark?.scanned_through as string | null) ?? null;
      return { ...source, status: sourceReadiness(mark, now), asOf };
    });
    const calculationTime = recapCalculationTime(sources, now);
    const cutoff = wrapCutoff(calculationTime);
    const stakes: RecapStake[] = [];
    for (let offset = 0; expected.length; offset += 500) {
      if (offset >= 100_000) throw new Error("Recap history requires a background export");
      const { data, error } = await db.from("performance_stakes").select("contract_address,season_id,market_id,league,kind,outcome,created_at,tx_hash,log_index")
        .eq("chain_id", ACTIVE_CHAIN_ID).eq("wallet", wallet).gte("created_at", WRAP.startsAt).lt("created_at", cutoff)
        .in("contract_address", expected.map((s) => s.address))
        .order("tx_hash").order("log_index").range(offset, offset + 499);
      if (error) throw error;
      stakes.push(...(data ?? []) as RecapStake[]);
      if (!data || data.length < 500) break;
    }
    const results: RecapResult[] = [];
    const ids = [...new Set(stakes.map((s) => s.market_id))];
    for (let batch = 0; batch < ids.length; batch += 100) {
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await db.from("performance_results").select("contract_address,season_id,market_id,state,winner_bitmap,resolved_at")
          .eq("chain_id", ACTIVE_CHAIN_ID).in("market_id", ids.slice(batch, batch + 100)).lt("resolved_at", cutoff)
          .order("contract_address").order("season_id").order("market_id").range(offset, offset + 499);
        if (error) throw error;
        results.push(...(data ?? []) as RecapResult[]);
        if (!data || data.length < 500) break;
      }
    }
    const recap = calculateRecap(await enrichRecap(stakes), results, sources, calculationTime);
    recap.snapshotId = randomUUID(); recap.network = ACTIVE_CHAIN_NAME; recap.generatedAt = new Date(now).toISOString();
    const { data: profile, error: profileError } = await db.from("profiles").select("username,favourite_team_id").eq("wallet_address", wallet).maybeSingle();
    if (profileError) throw profileError;
    recap.identity = recapIdentity(wallet, profile, await recapProfileTeams());
    if (sources.length && sources.every((s) => s.status === "ready")) {
      const { data: ranks, error: rankError } = await db.rpc("year_wrap_predictor_rank", { p_chain_id: ACTIVE_CHAIN_ID, p_wallet: wallet, p_start: WRAP.startsAt, p_cutoff: cutoff, p_sources: expected.map((s) => s.address) });
      if (rankError) throw rankError;
      const rank = ranks?.[0];
      if (rank) {
        recap.ranking = recapRanking(rank);
        if (recap.ranking.correct !== recap.correctPicks || recap.ranking.settled !== recap.settledPicks) throw new Error("Recap history changed during generation; retry required");
      } else if (recap.settledPicks) throw new Error("Recap ranking is missing an eligible wallet");
    }
    const { error: saveError } = await db.from("year_wrap_snapshots").insert({ id: recap.snapshotId, chain_id: ACTIVE_CHAIN_ID, wallet, year: WRAP.year, version: RECAP_VERSION, edition: recap.edition === "final" ? "final" : "live", payload: recap });
    if (saveError) {
      if (saveError.code !== "23505" || recap.edition !== "final") throw saveError;
      const { data: winner, error } = await db.from("year_wrap_snapshots").select("payload").eq("chain_id", ACTIVE_CHAIN_ID).eq("wallet", wallet).eq("year", WRAP.year).eq("version", RECAP_VERSION).eq("edition", "final").single();
      if (error) throw error;
      return Response.json(winner.payload, { headers });
    }
    return Response.json(recap, { headers });
  } catch (error) {
    console.error("[wrap] generation failed:", error instanceof Error ? error.message : "storage query failed");
    return Response.json({ error: "Your recap history is temporarily unavailable. Please try again shortly." }, { status: 503, headers });
  }
}

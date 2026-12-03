import "server-only";
import { createPublicClient, http, type Chain } from "viem";
import { ACTIVE_CHAIN, getChainEnv } from "./contracts";
import { MARKET_FACTORY_ADDRESS, MARKET_FACTORY_ABI, normalizeMarketInfo } from "./marketFactory";
import { marketQuestion, pickLabel, type TeamRef } from "./marketQuestion";
import { CUP_CONTRACTS, CUP_REGISTRY_ABI, CUP_TEAMS } from "./cup";
import type { ApiFixture } from "./api";
import type { RecapStake } from "./recapMetrics";

type Item = Record<string, unknown>;
const text = (value: unknown) => typeof value === "string" ? value.slice(0, 180) : "";
function list(value: unknown, key?: string): Item[] {
  if (Array.isArray(value)) return value as Item[];
  const item = value as { data?: unknown } | null;
  if (item?.data) return list(item.data, key);
  if (key && value && typeof value === "object") return list((value as Item)[key]);
  return [];
}
let cached: { until: number; values: unknown[] } | undefined;
async function publicMetadata() {
  if (cached && cached.until > Date.now()) return cached.values;
  const origin = (process.env.BACKEND_API_URL || "https://tickr-backend-ke9k.onrender.com").replace(/\/$/, "");
  const paths = ["/health", "/api/teams", "/api/fixtures", "/api/stocks/fixtures", "/api/chain/markets", "/api/stocks/markets", "/api/arena/clashes"];
  const values = await Promise.all(paths.map(async (path) => {
    try { const response = await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(6000), cache: "no-store" }); return response.ok ? await response.json() as unknown : null; }
    catch { return null; }
  }));
  // Never attach fixture identities from a backend configured for another chain.
  if ((values[0] as { chainEnv?: string } | null)?.chainEnv !== getChainEnv()) return paths.map(() => null);
  cached = { until: Date.now() + 60_000, values };
  return values;
}

export async function recapProfileTeams(): Promise<TeamRef[]> {
  const [, teams] = await publicMetadata();
  return list(teams) as unknown as TeamRef[];
}

export async function enrichRecap(stakes: RecapStake[]) {
  const [, teamsRaw, fixturesRaw, stocksRaw, marketsRaw, stockMarketsRaw, memesRaw] = await publicMetadata();
  const teams = list(teamsRaw) as unknown as TeamRef[];
  const fixtures = list(fixturesRaw) as unknown as ApiFixture[];
  const stockFixtures = list(stocksRaw);
  const markets = list(marketsRaw, "markets"), stockMarkets = list(stockMarketsRaw, "markets"), memes = list(memesRaw, "clashes");
  const rpc = getChainEnv() === "mainnet" ? process.env.NEXT_PUBLIC_BASE_MAINNET_RPC_URL || "https://mainnet.base.org" : process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || "https://base-sepolia-rpc.publicnode.com";
  const client = createPublicClient({ chain: ACTIVE_CHAIN as unknown as Chain, transport: http(rpc, { timeout: 6000, retryCount: 0 }) });
  // Legacy factories may be absent from today's backend market list. Read their
  // immutable question metadata in bounded batches, with explicit partial naming.
  const missing = [...new Map(stakes.filter((s) => s.kind === "market" && s.league === "crypto" && !markets.some((m) => String(m.id) === s.market_id && text(m.factoryAddress || MARKET_FACTORY_ADDRESS).toLowerCase() === s.contract_address.toLowerCase())).map((s) => [`${s.contract_address}:${s.market_id}`, s])).values()].slice(0, 300);
  try {
    const info = await client.multicall({ contracts: missing.map((s) => ({ address: s.contract_address as `0x${string}`, abi: MARKET_FACTORY_ABI, functionName: "marketInfo" as const, args: [BigInt(s.market_id)] as const })), allowFailure: true });
    info.forEach((r, i) => { if (r.status === "success") { const m = normalizeMarketInfo(r.result); markets.push({ id: missing[i].market_id, factoryAddress: missing[i].contract_address, templateId: m.templateId, params: m.params }); } });
  } catch { /* Keep generic labels when legacy metadata cannot be verified. */ }
  const fixtureMap = new Map(fixtures.map((f) => [String(f.fixtureId), f]));
  // Cup match metadata is batched. Facts still come from timestamped ledger events.
  const ids = [...new Set(stakes.filter((s) => s.kind === "cup_match" && /^\d+$/.test(s.market_id) && Number(s.market_id) < 64).map((s) => Number(s.market_id)))];
  const cup = new Map<number, { teamA: number; teamB: number; goalsA: number; goalsB: number; state: number }>();
  if (ids.length && CUP_CONTRACTS.registry) {
    try {
      const matches = await client.multicall({ contracts: ids.map((id) => ({ address: CUP_CONTRACTS.registry as `0x${string}`, abi: CUP_REGISTRY_ABI, functionName: "getMatch" as const, args: [id] as const })), allowFailure: true });
      matches.forEach((r, i) => { if (r.status === "success") cup.set(ids[i], r.result); });
    } catch { /* Named metadata is optional. Never invent names when RPC is unavailable. */ }
  }
  return stakes.map((row): RecapStake => {
    if (row.kind === "fixture") {
      const fixture = row.league === "stocks" ? stockFixtures.find((f) => String(f.fixtureId) === row.market_id && String(f.seasonId) === row.season_id) : fixtures.find((f) => f.fixtureId === row.market_id && f.seasonId === row.season_id);
      if (fixture?.home && fixture.away) {
        const home = fixture.home as { name: string }, away = fixture.away as { name: string };
        const team = row.outcome === 0 ? home.name : row.outcome === 2 ? away.name : undefined;
        const score = fixture as unknown as { homeGoals?: number | null; awayGoals?: number | null };
        const result = typeof score.homeGoals === "number" && typeof score.awayGoals === "number" ? `${score.homeGoals}–${score.awayGoals}` : undefined;
        return { ...row, detail: { title: `${home.name} vs ${away.name}`, pick: team || "Draw", team, result } };
      }
    }
    if (row.kind === "market" && row.league === "crypto") {
      const market = markets.find((m) => String(m.id) === row.market_id && text(m.factoryAddress || MARKET_FACTORY_ADDRESS).toLowerCase() === row.contract_address.toLowerCase());
      if (market && typeof market.templateId === "number" && typeof market.params === "string") {
        const pick = pickLabel(market.templateId, row.outcome, market.params, teams, fixtureMap);
        const named = teams.find((t) => pick === t.symbol || pick === `${t.symbol} wins`);
        return { ...row, detail: { title: marketQuestion(market.templateId, market.params, teams, fixtureMap), pick, team: named?.name } };
      }
    }
    if (row.kind === "market" && row.league === "stocks") {
      const market = stockMarkets.find((m) => String(m.id) === row.market_id);
      const name = market && text(market.name || market.symbol);
      if (market && name) return { ...row, detail: { title: `${name}: ${market.above ? "above" : "below"} $${(Number(market.targetPrice) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 4 })}`, pick: row.outcome === 0 ? "Yes" : "No", team: name } };
    }
    if (row.kind === "clash") {
      const clash = memes.find((m) => String(m.id) === row.market_id);
      if (clash) {
        const meme = text(clash.memeName || clash.memeSymbol), opponent = text(clash.opponentName || clash.opponentSymbol);
        if (meme && opponent) return { ...row, detail: { title: `${meme} vs ${opponent}`, pick: row.outcome === 0 ? `${meme} outperforms` : `${meme} does not outperform`, team: row.outcome === 0 ? meme : opponent } };
      }
    }
    if (row.kind === "cup_match") {
      const match = cup.get(Number(row.market_id));
      if (match) {
        const a = CUP_TEAMS.find((t) => t.teamId === match.teamA)?.symbol, b = CUP_TEAMS.find((t) => t.teamId === match.teamB)?.symbol;
        if (a && b) {
          const picked = row.outcome === 0 ? a : b;
          return { ...row, detail: { title: `${a} vs ${b} · Crypto Cup`, pick: picked, team: teams.find((t) => t.symbol === picked)?.name || picked } };
        }
      }
    }
    if (row.kind === "cup_outright") {
      const team = CUP_TEAMS.find((t) => t.teamId === row.outcome)?.symbol;
      if (team) return { ...row, detail: { title: "Crypto Cup champion", pick: team, team: teams.find((t) => t.symbol === team)?.name || team } };
    }
    return row;
  });
}

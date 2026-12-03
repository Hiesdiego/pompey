import { CONTRACTS } from "./contracts";
import { STOCK_CONTRACTS } from "./stockContracts";
import { MARKET_FACTORY_ADDRESSES } from "./marketFactory";
import { STOCK_MARKET_FACTORY_ADDRESS } from "./stockMarketContracts";
import { ARENA_CLASH_FACTORY_ADDRESS } from "./arenaContracts";
import { CUP_CONTRACTS } from "./cup";
import type { RecapLeague } from "./recapMetrics";

export function recapSources() {
  const sources: Array<{ address: string; label: string; league: RecapLeague; kind: string }> = [];
  const add = (address: string, label: string, league: RecapLeague, kind: string) => {
    if (/^0x[0-9a-f]{40}$/i.test(address) && !sources.some((s) => s.address === address.toLowerCase())) sources.push({ address: address.toLowerCase(), label, league, kind });
  };
  MARKET_FACTORY_ADDRESSES.forEach((a, i) => add(a, `Crypto markets ${i + 1}`, "crypto", "market"));
  add(CONTRACTS.predictionPool, "Crypto fixtures", "crypto", "fixture");
  add(STOCK_CONTRACTS.predictionPool, "Stock fixtures", "stocks", "fixture");
  add(STOCK_MARKET_FACTORY_ADDRESS, "Stock markets", "stocks", "market");
  add(ARENA_CLASH_FACTORY_ADDRESS, "Meme Arena", "memes", "clash");
  add(CUP_CONTRACTS.pool, "Cup legacy pool", "cup", "cup");
  add(CUP_CONTRACTS.matchPool, "Cup match pool", "cup", "cup");
  return sources;
}

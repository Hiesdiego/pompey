import { encodeAbiParameters, isAddress, parseAbi, parseAbiParameters } from "viem";
import type { CreationCandidate } from "./houseBotPlanner.js";
import type { StockListEntry } from "./stockListService.js";
import type { ArenaRegistryEntry } from "./arenaRegistryService.js";

export const STOCK_CREATION_ABI = parseAbi([
  "function createMarket(address,string,uint8,uint256,uint64,string) returns (uint256)",
  "function createdMarket(address,uint8,uint256,uint64) view returns (bool created,uint256 marketId)",
]);
export const CLASH_CREATION_ABI = parseAbi([
  "function createClash(address,string,uint8,address,string,uint64,bool,string) returns (uint256)",
  "function createdClash(address,address,uint64) view returns (bool created,uint256 marketId)",
  "function activeClash(address,address,uint64) view returns (bool created,uint256 marketId)",
]);
export const CLASH_CREATED_EVENT_ABI = parseAbi([
  "event ClashCreated(uint256 indexed clashId,address indexed memeToken,address indexed creator,address opponentToken,string memeSymbol,uint8 opponentKind,string opponentSymbol,string creatorName,uint64 windowStart,uint64 windowEnd,uint64 windowDuration,bool cupTie)",
]);
export const MAX_TARGET_TIME = 1798761599n;
const seedWei = 250n * 10n ** 18n;
const validAddress = (value: string) => isAddress(value, { strict: false }) && !/^0x0{40}$/i.test(value);
const symbolOK = (value: string) => Buffer.byteLength(value) > 0 && Buffer.byteLength(value) <= 16;
export function externalCreationCandidates(stocks: StockListEntry[], memes: ArenaRegistryEntry[],
  stockFactory: `0x${string}` | undefined, clashFactory: `0x${string}` | undefined,
  now = Date.now(), rng = Math.random): CreationCandidate[] {
  const out: CreationCandidate[] = [];
  const deadline = BigInt(Math.floor(now / 1000)) + 86400n;
  const freshStocks = stocks.filter(s => validAddress(s.contractAddress) && symbolOK(s.symbol) && s.hasNav &&
    Number(s.navPrice) > 0 && Number.isFinite(Number(s.navPrice)) && s.navUpdatedAt &&
    now - Date.parse(s.navUpdatedAt) >= -60000 && now - Date.parse(s.navUpdatedAt) <= 86400000);
  // Shuffle once per fleet creation check, rather than polling each wallet.
  const shuffled = <T>(rows: T[]) => rows.map(row => ({ row, order: rng() })).sort((a,b) => a.order-b.order).map(x => x.row);
  if (stockFactory && deadline <= MAX_TARGET_TIME) for (const s of shuffled(freshStocks).slice(0, 3)) {
    const direction = rng() < 0.5 ? 0 : 1;
    const target = BigInt(Math.round(Number(s.navPrice) * (direction === 0 ? 1.03 : 0.97) * 1e8));
    if (target <= 0n) continue;
    const terms = [s.contractAddress, s.symbol, direction, target, deadline] as const;
    const params = encodeAbiParameters(parseAbiParameters("address,string,uint8,uint256,uint64"), terms as any);
    out.push({ surface: "stock-market", factory: stockFactory, templateId: 3, terms, params,
      key: `create:stock:${params}`, seedWei, group: "stock:target", label: `STOCK TARGET ${s.symbol}` });
  }
  const eligible = shuffled(memes.filter(m => m.creationEnabled && validAddress(m.address) && symbolOK(m.symbol) &&
    Number.isFinite(m.priceUsd) && Number(m.priceUsd) > 0 && m.liquidityUsd >= 5000));
  let proposedMemes = 0;
  if (clashFactory) for (const meme of eligible) {
    if (proposedMemes >= 3) break;
    const before = out.length;
    const stock = freshStocks.find(s => s.contractAddress.toLowerCase() === meme.pairedStock?.address.toLowerCase());
    const derby = eligible.find(m => m.address.toLowerCase() !== meme.address.toLowerCase() &&
      m.pairedStock?.address && m.pairedStock.address.toLowerCase() === meme.pairedStock?.address.toLowerCase());
    for (const opponent of [stock ? { address: stock.contractAddress, symbol: stock.symbol, kind: 0 } : null,
      derby ? { address: derby.address, symbol: derby.symbol, kind: 1 } : null]) {
      if (!opponent || opponent.address.toLowerCase() === meme.address.toLowerCase()) continue;
      for (const duration of [3600n, 86400n]) {
        const terms = [meme.address, meme.symbol, opponent.kind, opponent.address, opponent.symbol, duration, false] as const;
        const params = encodeAbiParameters(parseAbiParameters("address,string,uint8,address,string,uint64,bool"), terms as any);
        out.push({ surface: "clash", factory: clashFactory, templateId: -1, terms, params,
          key: `create:clash:${params}`, seedWei, group: `clash:${opponent.kind}:${duration}`,
          label: `CLASH ${meme.symbol}/${opponent.symbol} ${duration === 3600n ? "blitz" : "standard"}` });
      }
    }
    if (out.length > before) proposedMemes++;
  }
  return out;
}

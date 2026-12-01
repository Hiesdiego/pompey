import "server-only";
import { jackpotScope } from "@tickr/shared/jackpot";
import { CONTRACTS, getChainEnv, SEASON_ID } from "./contracts";
import { STOCK_CONTRACTS, STOCK_SEASON_ID } from "./stockContracts";

export function campaignScope(): string {
  return jackpotScope(getChainEnv(), CONTRACTS.matchRegistryS1, String(SEASON_ID), STOCK_CONTRACTS.matchRegistry, String(STOCK_SEASON_ID));
}

export const CAMPAIGN_PRIVATE_HEADERS = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
export const CAMPAIGN_ROUND_COLUMNS = "scope,window_start,window_end,closes_at,fixtures,state,revision,reason,settled_at";
export const CAMPAIGN_ENTRY_COLUMNS = "id,window_start,wallet_address,picks,status,correct_picks,created_at,updated_at,settled_at";

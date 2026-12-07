import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { baseSepolia } from "viem/chains";

export function houseBotRpcUrls(primary: string, configured: string[]): string[] {
  return [...new Set([primary, "https://base-sepolia-rpc.publicnode.com", "https://sepolia.base.org", ...configured].filter(Boolean))].slice(0, 4);
}

/** Bounded sequential failover, shared by hosted and standalone bot execution.
 * Read failures never fan out to individual wallets or run retry storms. */
export function createHouseBotPublicClient(primary: string, configured: string[]): PublicClient {
  return createPublicClient({ chain: baseSepolia, pollingInterval: 10000,
    transport: fallback(houseBotRpcUrls(primary, configured).map(url => http(url, { timeout: 10000, retryCount: 0 })), { retryCount: 0 }),
  }) as PublicClient;
}

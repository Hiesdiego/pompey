import { parseAbi, parseEventLogs } from "viem";
import { arenaConfig, createArenaPublicClient } from "../arenaConfig.js";
import { MEME_CLASH_FACTORY_ABI } from "./arenaClashReader.js";
import { arenaTransactions } from "./arenaTransactions.js";

export const CUP_V2_ABI = parseAbi([
  "function cupRulesVersion() view returns (uint256)",
  "function createScheduledCupClash(address memeToken, string memeSymbol, address opponentToken, string opponentSymbol, uint64 windowDuration, uint64 kickoff) returns (uint256)",
  "function scheduledCupClash(address memeToken, address opponentToken, uint64 duration, uint64 kickoff) view returns (bool exists, uint256 clashId)",
]);

export async function verifyCupV2Factory(): Promise<void> {
  const version = await createArenaPublicClient().readContract({ address: arenaConfig.factoryAddress,
    abi: CUP_V2_ABI, functionName: "cupRulesVersion" });
  if (version !== 2n) throw new Error("Cup v2 requires the upgraded factory before seeding");
}

export function createdClashId(logs: Parameters<typeof parseEventLogs>[0]["logs"]): number {
  const events = parseEventLogs({ abi: MEME_CLASH_FACTORY_ABI, eventName: "ClashCreated", logs });
  if (events.length !== 1) throw new Error("Expected one confirmed ClashCreated event");
  return Number(events[0].args.clashId);
}

export type CupFinalState = { state: number; winner: 0 | 1 | null };

/** Only advance after a confirmed on-chain result or confirmed void/refund state. */
export async function finalizeExpiredCupClash(id: number): Promise<CupFinalState> {
  const { cupWallet } = await import("./arenaCupService.js");
  const { walletClient, account, chain } = cupWallet();
  return arenaTransactions.enqueue(async () => {
    const client = createArenaPublicClient();
    const read = () => client.readContract({ address: arenaConfig.factoryAddress,
      abi: MEME_CLASH_FACTORY_ABI, functionName: "clashSettlement", args: [BigInt(id)] });
    let settled = await read();
    if (Number(settled[2]) === 0) {
      try {
        const hash = await walletClient.writeContract({ address: arenaConfig.factoryAddress,
          abi: MEME_CLASH_FACTORY_ABI, functionName: "voidClash", args: [BigInt(id)], account, chain });
        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("Deadline void transaction reverted");
      } catch (error) {
        // A concurrent valid settlement wins the race; never manufacture a refund state.
        settled = await read();
        if (Number(settled[2]) === 0) throw error;
      }
      settled = await read();
    }
    const state = Number(settled[2]);
    return { state, winner: state === 1 ? (settled[3] === 1n ? 0 : 1) : null };
  });
}

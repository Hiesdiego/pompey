/**
 * Sponsored write primitive — every user transaction goes through
 * useSponsoredTransaction (gas-sponsored smart wallet), this adds
 * ABI encoding + receipt waiting + pending/error state.
 */

"use client";

import { usePrivy } from "@privy-io/react-auth";
import { useTickr } from "./useTickr";
import { spendingRequest } from "../lib/spendingControls";
import { useCallback, useState } from "react";
import { encodeFunctionData, type Abi, type Address, type Hex } from "viem";
import { useSponsoredTransaction } from "./useSponsoredTransaction";
import { getPublicClient } from "./usePublicClient";
import { toast } from "../components/Toast";

/** Clear message shown when a write is attempted before the wallet is ready. */
const WALLET_NOT_READY = "Your wallet is still connecting — try again in a moment.";

export function useContractWrite() {
  const { getAccessToken } = usePrivy();
  const { playerAddress } = useTickr();
  const { sendSponsoredTx, sendBatchedTx, ready } = useSponsoredTransaction();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reserveStake = useCallback(async (calls: Array<{ functionName: string; args?: unknown[] }>) => {
    const amount = calls.filter((c) => c.functionName === "stake").reduce((sum, c) => sum + BigInt(String(c.args?.at(-1) ?? 0)), 0n);
    if (amount <= 0n) return null;
    if (!playerAddress) throw new Error(WALLET_NOT_READY);
    const token = await getAccessToken();
    if (!token) throw new Error("Sign in again before staking.");
    const id = crypto.randomUUID();
    await spendingRequest(token, playerAddress, { action: "reserve", id, amount: amount.toString() });
    return { id, token, wallet: playerAddress };
  }, [getAccessToken, playerAddress]);

  const write = useCallback(
    async (params: {
      to?: Address;
      address?: Address;
      abi: Abi;
      functionName: string;
      args?: unknown[];
      label?: string;
      /**
       * Called the moment the tx is broadcast (hash known), BEFORE the
       * receipt is awaited. Use this for one-tap/optimistic UX: toast
       * immediately, reconcile later from invalidated queries.
       */
      onHashed?: (hash: Hex) => void;
    }): Promise<Hex> => {
      if (!ready) {
        // A disabled-but-clickable CTA would otherwise surface a vague
        // contract/rpc error — fail fast with something a human can act on.
        setError(WALLET_NOT_READY);
        toast.error("Wallet not ready", WALLET_NOT_READY);
        throw new Error(WALLET_NOT_READY);
      }
      setPending(true);
      setError(null);
      try {
        const data = encodeFunctionData({
          abi: params.abi,
          functionName: params.functionName,
          args: params.args as never[],
        });
        const reservation = await reserveStake([params]);
        const hash = await sendSponsoredTx({ to: params.to ?? params.address!, data });
        if (reservation) { try { await spendingRequest(reservation.token, reservation.wallet, { action: "broadcast", id: reservation.id, tx: hash }); } catch { /* Reservation remains counted if persistence is interrupted. */ } }
        // Optimistic callbacks fire at broadcast — the receipt can take
        // seconds; the UI should never block on it.
        params.onHashed?.(hash);
        const receipt = await getPublicClient().waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") {
          if (reservation) { try { await spendingRequest(reservation.token, reservation.wallet, { action: "release", id: reservation.id }); } catch { /* Keep spend counted if verification is unavailable. */ } }
          throw new Error(
            `${params.label ?? "Transaction"} reverted on-chain (tx ${hash}).`
          );
        }
        return hash;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        throw err instanceof Error ? err : new Error(msg);
      } finally {
        setPending(false);
      }
    },
    // Readiness and account changes must refresh the write guard.
    [sendSponsoredTx, reserveStake, ready]
  );

  /**
   * Batched write (improvement B) — multiple calls in one userOp on the
   * smart-wallet path; sequential sponsored txs on the embedded path.
   * Same receipt-waiting + onHashed semantics as write(), but onHashed
   * fires when the LAST call is broadcast.
   */
  const writeBatch = useCallback(
    async (
      calls: Array<{
        to?: Address;
        address?: Address;
        abi: Abi;
        functionName: string;
        args?: unknown[];
        label?: string;
      }>,
      opts?: { label?: string; onHashed?: (hash: Hex) => void }
    ): Promise<Hex> => {
      if (!ready) {
        setError(WALLET_NOT_READY);
        toast.error("Wallet not ready", WALLET_NOT_READY);
        throw new Error(WALLET_NOT_READY);
      }
      setPending(true);
      setError(null);
      try {
        const encoded = calls.map((c) => ({
          to: c.to ?? c.address!,
          data: encodeFunctionData({
            abi: c.abi,
            functionName: c.functionName,
            args: c.args as never[],
          }),
        }));
        const reservation = await reserveStake(calls);
        const hash = await sendBatchedTx(encoded);
        if (reservation) { try { await spendingRequest(reservation.token, reservation.wallet, { action: "broadcast", id: reservation.id, tx: hash }); } catch { /* Keep the reserved spend. */ } }
        opts?.onHashed?.(hash);
        const receipt = await getPublicClient().waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") {
          if (reservation) { try { await spendingRequest(reservation.token, reservation.wallet, { action: "release", id: reservation.id }); } catch { /* Keep spend counted if verification is unavailable. */ } }
          throw new Error(
            `${opts?.label ?? "Transaction"} reverted on-chain (tx ${hash}).`
          );
        }
        return hash;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        throw err instanceof Error ? err : new Error(msg);
      } finally {
        setPending(false);
      }
    },
    [sendBatchedTx, reserveStake, ready]
  );

  return { write, writeBatch, pending, status: pending ? "pending" : error ? "error" : "idle", error, clearError: () => setError(null), ready };
}

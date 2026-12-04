/** Automated, identified TICKR house participants on Base Sepolia. */

import type { PrivyClient } from "@privy-io/node";
import { encodeFunctionData, type Abi } from "viem";
import { logger } from "../lib/logger.js";

export interface PrivySendResult {
  /** Transaction hash, or the user operation hash when the call was
   *  gas-sponsored and Privy returned an empty hash. */
  hash: `0x${string}`;
  /** True when the hash is a user operation hash (sponsored flow):
   *  there is no L2 receipt to poll under that hash. */
  sponsored: boolean;
}

export class HouseBotPrivy {
  private client: PrivyClient | null = null;
  private readonly credentials: { appId: string; appSecret: string };
  private readonly authorizationPrivateKey: string;
  private readonly chainId: number;
  private readonly caip2: string;
  private readonly sponsorGas: boolean;

  constructor(opts: {
    appId: string;
    appSecret: string;
    authorizationPrivateKey: string;
    chainId: number;
    sponsorGas: boolean;
  }) {
    if (opts.chainId !== 84532) throw new Error("House bots are restricted to Base Sepolia");
    if (opts.sponsorGas) throw new Error("House bots require wallet-paid gas with confirmed receipts");
    this.credentials = { appId: opts.appId, appSecret: opts.appSecret };
    this.authorizationPrivateKey = opts.authorizationPrivateKey;
    this.chainId = opts.chainId;
    this.caip2 = `eip155:${opts.chainId}`;
    this.sponsorGas = opts.sponsorGas;
  }

  /**
   * Send one contract call (value always 0: the bots only call
   * approve, stake, claim, claimVoid and createMarket) from a bot
   * wallet. Throws on any Privy or broadcast failure; the caller
   * treats a throw as a failed attempt (counted against the caps,
   * never retried hot).
   */
  async sendContractCall(opts: {
    walletId: string;
    to: `0x${string}`;
    abi: Abi | readonly unknown[];
    functionName: string;
    args: readonly unknown[];
    idempotencyKey: string;
  }): Promise<PrivySendResult> {
    const data = encodeFunctionData({
      abi: opts.abi as Abi,
      functionName: opts.functionName,
      args: opts.args as never,
    });
    return this.sendEncodedCall({ walletId: opts.walletId, to: opts.to, data, idempotencyKey: opts.idempotencyKey });
  }

  async sendEncodedCall(opts: { walletId: string; to: `0x${string}`; data: `0x${string}`; idempotencyKey: string }): Promise<PrivySendResult> {
    if (!this.client) {
      const { PrivyClient } = await import("@privy-io/node");
      this.client = new PrivyClient(this.credentials);
    }
    const response = await this.client.wallets().ethereum().sendTransaction(opts.walletId, {
      idempotency_key: opts.idempotencyKey,
      caip2: this.caip2,
      params: {
        transaction: {
          to: opts.to,
          value: "0x0",
          data: opts.data,
          chain_id: this.chainId,
        },
      },
      ...(this.sponsorGas ? { sponsor: true } : {}),
      authorization_context: {
        authorization_private_keys: [this.authorizationPrivateKey],
      },
    });
    const hash = (response.hash ?? "") as string;
    if (this.sponsorGas && hash === "") {
      // Sponsored responses return an empty hash plus a user
      // operation hash until the operation confirms on-chain.
      const userOpHash = (response as { user_operation_hash?: string }).user_operation_hash ?? "";
      if (userOpHash === "") {
        throw new Error("[HouseBotPrivy] sponsored send returned neither hash nor user_operation_hash");
      }
      logger.info("[HouseBots] sponsored call broadcast", {
        walletId: opts.walletId,
        to: opts.to,
        userOperationHash: userOpHash,
      });
      return { hash: userOpHash as `0x${string}`, sponsored: true };
    }
    if (hash === "") {
      throw new Error("[HouseBotPrivy] send returned an empty transaction hash");
    }
    return { hash: hash as `0x${string}`, sponsored: false };
  }
}

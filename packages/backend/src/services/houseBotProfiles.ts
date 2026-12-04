/** Automated, identified TICKR house participants on Base Sepolia. */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { HouseBotWalletConfig } from "../houseBotConfig.js";
import { logger } from "../lib/logger.js";

interface ProfileRow {
  wallet_address: string;
  username: string;
  username_set_season: number;
  favourite_team_id: number;
  favourite_team_set_season: number;
  bio: string;
  updated_at: string;
}

export class HouseBotProfiles {
  private readonly db: SupabaseClient | null;
  private readonly seasonId: number;

  constructor(db: SupabaseClient | null, seasonId: bigint) {
    this.db = db;
    this.seasonId = Number(seasonId);
  }

  /** Claim profiles for every bot that does not have one yet. */
  async syncAll(bots: readonly HouseBotWalletConfig[]): Promise<void> {
    if (!this.db) {
      logger.info(
        "[HouseBots] profile sync skipped: Supabase not configured (metadata kept in the state file only)"
      );
      return;
    }
    if (bots.length === 0) return;
    try {
      const addresses = bots.map((b) => b.address.toLowerCase());
      const { data: existing, error: existingError } = await this.db
        .from("profiles")
        .select("wallet_address")
        .in("wallet_address", addresses);
      if (existingError) throw new Error(existingError.message);
      const haveProfile = new Set(
        ((existing ?? []) as { wallet_address: string }[]).map((r) => r.wallet_address)
      );

      const missing = bots.filter((b) => !haveProfile.has(b.address.toLowerCase()));
      if (missing.length === 0) {
        logger.info("[HouseBots] profiles already present for every bot", { bots: bots.length });
        return;
      }

      const { data: clashes, error: clashError } = await this.db
        .from("profiles")
        .select("wallet_address, username")
        .in(
          "username",
          missing.map((b) => b.username)
        );
      if (clashError) throw new Error(clashError.message);
      const takenBy = new Map(
        ((clashes ?? []) as { wallet_address: string; username: string }[]).map((r) => [
          r.username,
          r.wallet_address,
        ])
      );

      const now = new Date().toISOString();
      const rows: ProfileRow[] = [];
      for (const bot of missing) {
        const holder = takenBy.get(bot.username);
        if (holder && holder !== bot.address.toLowerCase()) {
          logger.warn("[HouseBots] profile skipped: username already claimed by another wallet", {
            bot: bot.address,
            username: bot.username,
          });
          continue;
        }
        rows.push({
          wallet_address: bot.address.toLowerCase(),
          username: bot.username,
          username_set_season: this.seasonId,
          favourite_team_id: bot.favouriteTeamId,
          favourite_team_set_season: this.seasonId,
          bio: "Automated TICKR house participant. " + bot.bio.slice(0, 125),
          updated_at: now,
        });
      }
      if (rows.length === 0) return;

      const { error: upsertError } = await this.db
        .from("profiles")
        .upsert(rows, { onConflict: "wallet_address" });
      if (upsertError) throw new Error(upsertError.message);
      logger.info("[HouseBots] profiles claimed", {
        claimed: rows.length,
        usernames: rows.map((r) => r.username),
      });
    } catch (err) {
      logger.error("[HouseBots] profile sync failed (bots keep staking; will retry next boot)", {
        error: String(err),
      });
    }
  }
}

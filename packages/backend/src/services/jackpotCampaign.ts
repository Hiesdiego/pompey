import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JACKPOT, drawJackpot, fixtureKey, jackpotWindows, type JackpotFixture, type JackpotRound } from "@tickr/shared/jackpot";
import { runLoop, type LoopHandle } from "../lib/loop.js";

export interface CampaignFixture extends JackpotFixture { settled: boolean }
export interface JackpotProducer {
  scope: string;
  fixtures: () => CampaignFixture[];
  pool: (fixture: JackpotFixture) => Promise<{ settled: boolean; voided: boolean; winningOutcome: number | null }>;
}

/** Produces durable shared draws and records contract results without page traffic. */
export class JackpotCampaign {
  private loop: LoopHandle | null = null;
  constructor(private readonly db: SupabaseClient | null, private readonly producer: JackpotProducer) {}

  start(): void {
    if (this.db && !this.loop) this.loop = runLoop("jackpot", 60_000, () => this.tick());
  }
  stop(): void { this.loop?.stop(); this.loop = null; }

  async tick(now = Date.now()): Promise<void> {
    if (!this.db) return;
    const db = this.db;
    const { scope } = this.producer;
    const fixtures = this.producer.fixtures();
    // Both lifecycle caches must have loaded before drawing mixed windows.
    if (!fixtures.some((f) => f.league === "crypto") || !fixtures.some((f) => f.league === "stocks")) return;
    const { data, error } = await db.from("jackpot_rounds").select("*").eq("scope", scope).order("window_start");
    if (error) throw new Error(`Jackpot rounds: ${error.message}`);
    const rounds = (data ?? []) as JackpotRound[];
    for (const window of jackpotWindows()) {
      if (rounds.some((r) => Date.parse(r.window_start) === Date.parse(window.start))) continue;
      const selected = drawJackpot(fixtures.filter((f) => !f.settled), window.start, window.end, now, randomInt);
      if (!selected) continue;
      // Only persist public fields. Pool results are filled by the settlement pass.
      const drawn = selected.map(({ league, seasonId, fixtureId, home, away, kickoff }) => ({ league, seasonId, fixtureId, home, away, kickoff, outcome: null, voided: false }));
      const { error: insertError } = await db.from("jackpot_rounds").upsert({
        scope, window_start: window.start, window_end: window.end,
        closes_at: new Date(Math.min(...selected.map((f) => Date.parse(f.kickoff))) - JACKPOT.lockMs).toISOString(),
        fixtures: drawn,
      }, { onConflict: "scope,window_start", ignoreDuplicates: true });
      if (insertError) throw new Error(`Jackpot draw: ${insertError.message}`);
    }
    const current = new Map(fixtures.map((f) => [fixtureKey(f), f]));
    for (const round of rounds.filter((r) => r.state === "active")) {
      const updated = round.fixtures.map((f) => ({ ...f }));
      let reason: string | null = null;
      for (const fixture of updated) {
        if (fixture.outcome !== null || fixture.voided) continue;
        const live = current.get(fixtureKey(fixture));
        if (!live) continue; // An unavailable source is never a loss or draw.
        const kickoff = Date.parse(live.kickoff);
        if (kickoff < Date.parse(fixture.kickoff)) reason = "A selected fixture was brought forward; the round is void.";
        if (kickoff >= Date.parse(round.window_end) || kickoff < Date.parse(round.window_start)) reason = "A selected fixture moved outside this jackpot window; the round is void.";
        fixture.kickoff = live.kickoff;
        if (live.voided) {
          fixture.voided = true;
          reason = "A selected fixture was voided; the round is void.";
        }
      }
      // A known void must still settle when another fixture's RPC is down.
      if (!reason) for (const fixture of updated) {
        if (fixture.outcome !== null || fixture.voided) continue;
        const live = current.get(fixtureKey(fixture));
        if (live && (live.settled || Date.parse(live.kickoff) <= now)) {
          const pool = await this.producer.pool(fixture);
          if (pool.voided) {
            fixture.voided = true;
            reason = "A selected fixture was voided; the round is void.";
            break;
          } else if (pool.settled && (pool.winningOutcome === 0 || pool.winningOutcome === 1 || pool.winningOutcome === 2)) {
            fixture.outcome = pool.winningOutcome;
          }
        }
      }
      if (!reason && JSON.stringify(updated) === JSON.stringify(round.fixtures)) continue;
      const { error: recordError } = await db.rpc("record_jackpot_round", {
        p_scope: scope, p_window_start: round.window_start, p_revision: round.revision,
        p_fixtures: updated, p_closes_at: round.closes_at, p_void_reason: reason,
      });
      if (recordError) throw new Error(`Jackpot settlement: ${recordError.message}`);
    }
  }
}

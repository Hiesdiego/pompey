import assert from "node:assert/strict";
import test from "node:test";
import { calculateLeaguePerformance, type PerformanceStake, type PerformanceResult } from "./performanceMetrics";
const unit = 10n ** 18n;
const stake = (overrides: Partial<PerformanceStake> = {}): PerformanceStake => ({ contract_address: "0xAAA", season_id: "1", market_id: "0", league: "crypto", kind: "market", outcome: 0, amount_tick: (10n * unit).toString(), ...overrides });
const result = (overrides: Partial<PerformanceResult> = {}): PerformanceResult => ({ contract_address: "0xaaa", season_id: "1", market_id: "0", state: "resolved", winner_bitmap: "1", payout_per_share: (2n * unit).toString(), gross_pool: (50n * unit).toString(), winning_total: (20n * unit).toString(), resolved_at: "2026-12-01T00:00:00Z", ...overrides });

test("market identities include contract and season, and net result includes hedges and top-ups", () => {
  const data = calculateLeaguePerformance([
    stake(), stake({ outcome: 1, amount_tick: (15n * unit).toString() }),
    stake({ contract_address: "0xbbb", league: "stocks" }),
    stake({ season_id: "2" }),
  ], [result(), result({ contract_address: "0xbbb", payout_per_share: (3n * unit).toString(), gross_pool: (80n * unit).toString() })], []);
  assert.equal(data.byLeague[0].netPnlTick, (-5n * unit).toString());
  assert.equal(data.byLeague[0].openStakeTick, (10n * unit).toString());
  assert.equal(data.byLeague[1].netPnlTick, (20n * unit).toString());
  assert.equal(data.netPnlTick, (15n * unit).toString());
  assert.equal(data.feesPaidTick, (15n * unit).toString());
});
test("winning fixtures use actual claims, without applying today's fee to an old result", () => {
  const rows = [stake({ kind: "fixture", league: "stocks" })];
  const results = [result({ payout_per_share: null })];
  const pending = calculateLeaguePerformance(rows, results, []);
  assert.equal(pending.incomplete, 1);
  assert.equal(pending.roi, null);
  const claimed = calculateLeaguePerformance(rows, results, [{ contract_address: "0xaaa", season_id: "1", market_id: "0", payout_tick: (23n * unit).toString() }]);
  assert.equal(claimed.incomplete, 0);
  assert.equal(claimed.netPnlTick, (13n * unit).toString());
  assert.equal(claimed.feesPaidTick, (2n * unit).toString());
  assert.equal(claimed.roi, 130);
});
test("voids are excluded from ROI and losing picks finish at a full loss", () => {
  const data = calculateLeaguePerformance([stake(), stake({ market_id: "1", outcome: 1 })], [result({ state: "voided" }), result({ market_id: "1", payout_per_share: null })], []);
  assert.equal(data.byLeague[0].voided, 1);
  assert.equal(data.byLeague[0].settled, 1);
  assert.equal(data.netPnlTick, (-10n * unit).toString());
  assert.equal(data.feesPaidTick, "0");
  assert.equal(data.roi, -100);
});
test("rounding happens once per cumulative outcome stake, as in the contracts", () => {
  const data = calculateLeaguePerformance([stake({ amount_tick: "1" }), stake({ amount_tick: "1" })], [result({ payout_per_share: "1500000000000000000", gross_pool: "4", winning_total: "2" })], []);
  assert.equal(data.netPnlTick, "1");
  assert.equal(data.feesPaidTick, "1");
});

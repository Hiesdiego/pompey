import assert from "node:assert/strict";
import test from "node:test";
import { calculateRecap, type RecapStake, type RecapResult, type RecapSource } from "./recapMetrics";
import { recapCards } from "./recapCards";

const now = Date.parse("2027-01-03T12:00:00Z");
const source: RecapSource = { address: "0xaaa", label: "Crypto", league: "crypto", status: "ready", asOf: "2027-01-01T01:00:00Z" };
const stake = (overrides: Partial<RecapStake> = {}): RecapStake => ({ contract_address: "0xaaa", season_id: "1", market_id: "0", kind: "fixture", league: "crypto", outcome: 0, created_at: "2026-12-01T12:00:00Z", tx_hash: "0x1", log_index: 0, ...overrides });
const result = (overrides: Partial<RecapResult> = {}): RecapResult => ({ contract_address: "0xaaa", season_id: "1", market_id: "0", state: "resolved", winner_bitmap: "1", resolved_at: "2026-12-02T12:00:00Z", ...overrides });

test("contract identity, event replay and top-ups cannot merge or inflate picks", () => {
  const rows = [stake(), stake(), stake({ tx_hash: "0x2" }), stake({ contract_address: "0xbbb", tx_hash: "0x3", league: "stocks" })];
  const data = calculateRecap(rows, [result(), result({ contract_address: "0xbbb", winner_bitmap: "2" })], [source], now);
  assert.equal(data.predictions, 2); assert.equal(data.markets, 2); assert.equal(data.accuracy, 50); assert.equal(data.leagues, 2);
});
test("hedges, voids, undated and post-year settlements do not enter accuracy", () => {
  const rows = [stake(), stake({ outcome: 1, tx_hash: "0x2" }), stake({ market_id: "1", tx_hash: "0x3" }), stake({ market_id: "2", tx_hash: "0x4" }), stake({ market_id: "3", tx_hash: "0x5" })];
  const data = calculateRecap(rows, [result(), result({ market_id: "1", state: "voided" }), result({ market_id: "2", resolved_at: "invalid" }), result({ market_id: "3", resolved_at: "2027-01-01T00:00:00Z" })], [source], now);
  assert.equal(data.predictions, 5); assert.equal(data.settledPicks, 0); assert.equal(data.accuracy, null);
});
test("Cup kinds are separate contests and WAT year boundaries remain intact", () => {
  const data = calculateRecap([
    stake({ league: "cup", kind: "cup_match", season_id: "cup:match", created_at: "2025-12-31T23:00:00Z" }),
    stake({ league: "cup", kind: "cup_outright", season_id: "cup:outright", tx_hash: "0x2" }),
    stake({ tx_hash: "0x3", created_at: "2026-12-31T23:00:00Z" }),
  ], [], [source], now);
  assert.equal(data.predictions, 2); assert.equal(data.markets, 2); assert.equal(data.activeDays, 2);
});
test("empty syncing history is never described as a new user's debut", () => {
  const data = calculateRecap([], [], [{ ...source, status: "unavailable", asOf: null }], now);
  assert.equal(data.edition, "syncing"); assert.match(data.dee, /collecting your history/);
  const cards = recapCards(data); assert.match(cards[0].stat, /syncing/); assert.ok(!JSON.stringify(cards).includes("debut"));
});
test("final edition requires every source through year end; December remains live", () => {
  assert.equal(calculateRecap([], [], [source], now).edition, "final");
  assert.equal(calculateRecap([], [], [{ ...source, asOf: "2026-12-31T22:59:59Z" }], now).edition, "live");
  assert.equal(calculateRecap([], [], [source], Date.parse("2026-12-15T12:00:00Z")).edition, "live");
  assert.equal(calculateRecap([], [], [], now).edition, "syncing");
});
test("named milestones and strongest settled run feed factual booth scripts", () => {
  const rows = [0, 1, 2].map((i) => stake({ market_id: String(i), tx_hash: `0x${i}`, created_at: `2026-12-0${i + 1}T12:00:00Z`, detail: { title: "Bitcoin vs Ethereum", pick: "Bitcoin", team: "Bitcoin" } }));
  const results = [0, 1, 2].map((i) => result({ market_id: String(i), resolved_at: `2026-12-0${i + 2}T12:00:00Z` }));
  const data = calculateRecap(rows, results, [source], now);
  assert.equal(data.longestStreak, 3); assert.equal(data.favouriteTeam, "Bitcoin");
  assert.equal(data.firstPick?.title, "Bitcoin vs Ethereum"); assert.match(data.rekt, /3 correct calls/);
  assert.ok(recapCards(data).some((c) => c.id === "streak"));
});

test("January score metadata cannot leak into a December first-pick memory", () => {
  const data = calculateRecap([stake({ detail: { title: "Bitcoin vs Ethereum", pick: "Bitcoin", result: "4–0" } })], [result({ resolved_at: "2027-01-02T00:00:00Z" })], [source], now);
  assert.equal(data.settledPicks, 0);
  assert.ok(!data.firstPick?.result.includes("4–0"));
});

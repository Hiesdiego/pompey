import assert from "node:assert/strict";
import test from "node:test";
import { buildYearWrap, wrapCutoff, wrapIsVisible, recapBadgeWindow, WRAP, WRAP_AVAILABILITY, type WrapStake } from "./yearWrap";

const now = Date.parse("2027-01-05T12:00:00+01:00");
test("login badge expires after 30 seconds and navigation does not restart it", () => {
  const first = recapBadgeWindow(undefined, 1000);
  assert.equal(first.remaining, 30_000);
  assert.equal(recapBadgeWindow(first.deadline, 30_000).remaining, 1000);
  assert.equal(recapBadgeWindow(first.deadline, 31_000).remaining, 0);
  assert.equal(recapBadgeWindow(first.deadline, 90_000).remaining, 0);
});
function row(overrides: Partial<WrapStake> = {}): WrapStake {
  return { season_id: 1, market_id: "1", template_id: 0, outcome: 0, block_timestamp: "2026-12-01T12:00:00Z", markets: { state: "resolved", winner_bitmap: "1", resolved_at: "2026-12-02T12:00:00Z" }, ...overrides };
}

test("launch is December 4 at midnight UTC, not midnight WAT", () => {
  assert.equal(Date.parse(WRAP.opensAt), Date.parse("2026-12-04T00:00:00Z"));
  assert.equal(wrapIsVisible(Date.parse("2026-12-04T00:00:00+01:00")), false);
  assert.equal(wrapIsVisible(Date.parse("2026-12-03T23:59:59.999Z")), false);
  assert.equal(wrapIsVisible(Date.parse("2026-12-04T00:00:00Z")), true);
  assert.equal(WRAP_AVAILABILITY, "Available from 4 December 2026 at 00:00 UTC until 7 January 2027 at 23:00 UTC.");
});

test("campaign includes all January 7 in WAT, and closes exactly at January 8", () => {
  assert.equal(wrapIsVisible(Date.parse(WRAP.opensAt) - 1), false);
  assert.equal(wrapIsVisible(Date.parse(WRAP.opensAt)), true);
  assert.equal(wrapIsVisible(Date.parse(WRAP.closesAt) - 1), true);
  assert.equal(wrapIsVisible(Date.parse(WRAP.closesAt)), false);
  assert.equal(Date.parse(wrapCutoff(now)), Date.parse(WRAP.endsAt));
});

test("top-ups count once and hedged markets never inflate accuracy", () => {
  const result = buildYearWrap([row(), row(), row({ market_id: "2" }), row({ market_id: "2", outcome: 1 })], now);
  assert.equal(result.predictions, 3);
  assert.equal(result.markets, 2);
  assert.equal(result.settledPicks, 1);
  assert.equal(result.correctPicks, 1);
  assert.equal(result.accuracy, 100);
  assert.equal(result.favouriteFormat, "Top gainer");
});

test("year boundaries use WAT and settlements after cutoff stay unknown", () => {
  const result = buildYearWrap([
    row({ block_timestamp: "2025-12-31T23:00:00Z" }),
    row({ market_id: "2", block_timestamp: "2026-12-31T23:00:00Z" }),
    row({ market_id: "3", block_timestamp: "2025-12-31T22:59:59Z" }),
    row({ market_id: "4", markets: { state: "resolved", winner_bitmap: "1", resolved_at: "2027-01-01T00:00:00Z" } }),
  ], now);
  assert.equal(result.markets, 2);
  assert.equal(result.settledPicks, 1);
  assert.equal(result.activeDays, 2);
});

test("seasons keep duplicate market ids separate; voids and missing metadata are excluded", () => {
  const result = buildYearWrap([
    row(), row({ season_id: 2 }),
    row({ market_id: "2", markets: { state: "voided", winner_bitmap: "1", resolved_at: "2026-12-02T12:00:00Z" } }),
    row({ market_id: "3", markets: { state: "resolved", winner_bitmap: null, resolved_at: null } }),
  ], now);
  assert.equal(result.markets, 4);
  assert.equal(result.seasons, 2);
  assert.equal(result.settledPicks, 2);
});

test("December recaps exclude future picks and settlements; empty records have no accuracy", () => {
  const december = Date.parse("2026-12-15T12:00:00Z");
  const result = buildYearWrap([row({ block_timestamp: "2026-12-16T00:00:00Z" })], december);
  assert.equal(result.predictions, 0);
  assert.equal(result.accuracy, null);
  assert.equal(result.standout, null);
  assert.equal(buildYearWrap([row({ markets: { state: "resolved", winner_bitmap: "1", resolved_at: "2026-12-16T00:00:00Z" } })], december).settledPicks, 0);
});

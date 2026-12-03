import assert from "node:assert/strict";
import test from "node:test";
import { recapCalculationTime, reusableSnapshot, sourceReadiness } from "./recapPolicy";

test("missing, stale or unproven live history cannot be marked ready", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const checkpoint = { history_complete: true, scanned_through: "2026-12-04T11:59:45Z", updated_at: "2026-12-04T11:59:45Z" };
  assert.equal(sourceReadiness(undefined, now), "unavailable");
  assert.equal(sourceReadiness(checkpoint, now), "ready");
  assert.equal(sourceReadiness({ ...checkpoint, history_complete: false }, now), "syncing");
  assert.equal(sourceReadiness({ ...checkpoint, updated_at: "2026-12-04T10:00:00Z" }, now), "unavailable");
  assert.equal(sourceReadiness({ ...checkpoint, scanned_through: "2026-12-01T00:00:00Z" }, now), "syncing");
});
test("final readiness requires the exact year cutoff, with durable provenance", () => {
  const now = Date.parse("2027-01-03T00:00:00Z");
  const checkpoint = { history_complete: true, scanned_through: "2026-12-31T23:00:00Z", updated_at: "2027-01-01T00:00:00Z" };
  assert.equal(sourceReadiness(checkpoint, now), "ready");
  assert.equal(sourceReadiness({ ...checkpoint, scanned_through: "2026-12-31T22:59:59Z" }, now), "syncing");
  assert.equal(sourceReadiness({ ...checkpoint, history_complete: false }, now), "syncing");
});
test("draft cache expires after five minutes and cannot cross the year boundary", () => {
  const created = "2026-12-31T22:59:00Z", draft = { edition: "live" as const, cutoff: created };
  assert.equal(reusableSnapshot(draft, created, Date.parse(created) + 1000), true);
  assert.equal(reusableSnapshot(draft, created, Date.parse(created) + 300_000), false);
  assert.equal(reusableSnapshot(draft, created, Date.parse("2026-12-31T23:00:00Z")), false);
  assert.equal(reusableSnapshot({ ...draft, edition: "final" }, created, Date.parse("2027-01-07T00:00:00Z")), true);
});

test("ready cohorts use the oldest proven cutoff for both ranking and personal stats", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const source = { address: "0x1", label: "Crypto", league: "crypto" as const, status: "ready" as const, asOf: "2026-12-04T11:59:45Z" };
  assert.equal(recapCalculationTime([source, { ...source, asOf: "2026-12-04T11:59:30Z" }], now), Date.parse("2026-12-04T11:59:30Z"));
  assert.equal(recapCalculationTime([{ ...source, status: "syncing" }], now), now);
  assert.equal(recapCalculationTime([], now), now);
});

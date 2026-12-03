import assert from "node:assert/strict";
import test from "node:test";
import { recapIdentity, recapRanking, recapRankLabel } from "./recapIdentity";
import { calculateRecap, type RecapRank } from "./recapMetrics";
import { recapCards } from "./recapCards";

const wallet = "0x1234567890abcdef1234567890abcdef1234abcd";
const profile = { username: "tickr_fan", favourite_team_id: 0 };
const teams = [{ teamId: 0, name: "Bitcoin", symbol: "BTC" }];
const rank = (overrides: Partial<RecapRank> = {}): RecapRank => ({ status: "ranked", place: 1, cohortSize: 100, correct: 12, settled: 20, tied: 1, topPercent: 1, ...overrides });

test("identity uses the profile favourite including team zero and exposes only a shortened wallet", () => {
  const identity = recapIdentity(wallet, profile, teams);
  assert.equal(identity.username, "tickr_fan"); assert.equal(identity.walletLabel, "0x1234…abcd");
  assert.equal(identity.favouriteCrypto, "Bitcoin (BTC)"); assert.equal(identity.favouriteCryptoStatus, "set");
  assert.ok(!JSON.stringify(identity).includes(wallet));
});
test("missing profile and unavailable team metadata have distinct honest states", () => {
  assert.equal(recapIdentity(wallet, null, teams).favouriteCryptoStatus, "unset");
  const identity = recapIdentity(wallet, profile, []);
  assert.equal(identity.favouriteCrypto, null); assert.equal(identity.favouriteCryptoStatus, "unavailable");
});
test("percentile tiers round conservatively and never promote a tiny cohort to top 1%", () => {
  assert.equal(recapRankLabel(rank()), "Top 1% of predictors");
  assert.equal(recapRankLabel(rank({ cohortSize: 5, topPercent: 20 })), "Top 20% of predictors");
  assert.equal(recapRankLabel(rank({ place: 10, topPercent: 11 })), "Top 20% of predictors");
  assert.equal(recapRankLabel(rank({ cohortSize: 1, topPercent: 100 })), "Rank #1 of 1");
  assert.equal(recapRankLabel(rank({ correct: 0, topPercent: 100 })), "Rank #1 of 100");
  assert.equal(recapRankLabel(rank({ tied: 20, topPercent: 20 })), "Top 20% of predictors");
});
test("rank normalization preserves tied competition ranks and rejects impossible data", () => {
  assert.equal(recapRanking({ place: "1", cohort_size: "5", correct: "12", settled: "20", tied: "2", top_percent: 40 }).tied, 2);
  assert.throws(() => recapRanking({ place: 1, cohort_size: 5, correct: 12, settled: 10, tied: 1, top_percent: 20 }));
  assert.throws(() => recapRanking({ place: 4, cohort_size: 5, correct: 1, settled: 10, tied: 3, top_percent: 100 }));
  assert.throws(() => recapRanking({ place: 1, cohort_size: 5, correct: 12, settled: 20, tied: 1, top_percent: 1 }));
});
test("overview card includes identity, favourite crypto and rank even with an empty history", () => {
  const data = calculateRecap([], [], [], Date.parse("2026-12-15T00:00:00Z"));
  data.identity = recapIdentity(wallet, profile, teams); data.ranking = rank();
  const overview = recapCards(data)[0];
  assert.match(overview.identity!, /@tickr_fan.*0x1234…abcd/);
  assert.ok(overview.highlights!.includes("Favourite crypto: Bitcoin (BTC)"));
  assert.ok(overview.highlights!.includes("Top 1% of predictors"));
});

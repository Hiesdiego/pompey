import assert from "node:assert/strict";
import test from "node:test";
import { matchStory, nextBand, speakingTurns, fallbackLine, type Observation, type Kind } from "./leagueCommentaryStory.js";
import { validateLeagueOutput } from "./leagueCommentaryValidation.js";

const sample = (minute: number, scoreA: number, scoreB: number, bpsA: number | null = 0, bpsB: number | null = 0): Observation => ({ minute, scoreA, scoreB, bpsA, bpsB });
const story = (current: Observation, previous: Observation | null, history: Observation[] = [], kind: Kind = "score", forfeit = false) =>
  matchStory({ current, previous, history, kind, forfeit, teamA: "NVDA", teamB: "AAPL", league: "stocks" });

test("story recognizes equalizers, lead changes, observed comebacks and score reductions", () => {
  assert.equal(story(sample(8, 2, 2), sample(7, 1, 2)).event, "equalizer");
  assert.equal(story(sample(8, 3, 2), sample(7, 1, 2)).event, "lead_change");
  assert.equal(story(sample(8, 3, 2), sample(7, 2, 2), [sample(2, 0, 2)]).event, "comeback");
  assert.equal(story(sample(8, 3, 2), sample(7, 2, 2)).event, "goal");
  const correction = story(sample(8, 1, 2), sample(7, 3, 2));
  assert.equal(correction.event, "score_reduction");
  assert.match(correction.statements.primary, /reduced from 3-2/);
  assert.ok(!story(sample(8, 3, 2), sample(7, 2, 2)).statements.history);
});

test("analytics uses actual observation intervals, signed moves and correct beneficiary", () => {
  const analytics = story(sample(15, 0, 2, -24, 9), sample(10, 0, 1), [sample(8, 0, 1, -10, 3)], "interval");
  assert.equal(analytics.event, "pressure");
  assert.match(analytics.statements.bandA, /-0.25%.*goal for AAPL/);
  assert.match(analytics.statements.momentumA, /-0.14 percentage points since 8'/);
  assert.match(analytics.statements.moveB, /AAPL is \+0.09%/);
  assert.equal(story(sample(15, 2, 2, 9, 9), null, [], "interval").statements.primary.includes("leads"), false);
  assert.ok(!story(sample(15, 0, 0), null, [sample(1, 0, 0)], "interval").statements.momentumA);
});

test("outward scoring bands match the crypto rounding and stock band boundaries", () => {
  for (const [bps, target] of [[0, 25], [24, 25], [25, 75], [74, 75], [75, 125], [-25, -75]]) assert.equal(nextBand(bps, "crypto").target, target);
  for (const [bps, target] of [[0, 10], [9, 10], [10, 25], [25, 75], [599, 600], [600, 900], [900, 1200], [-24, -25]]) assert.equal(nextBand(bps, "stocks").target, target);
});

test("Dee hosts, Rekt supports, and Ora supplies bulletins for their reactions", () => {
  const goal = story(sample(12, 3, 0), sample(11, 2, 0));
  assert.deepEqual(speakingTurns(goal, "score", []), ["professional", "witty"]);
  assert.deepEqual(speakingTurns(goal, "kickoff", []), ["professional", "witty"]);
  assert.deepEqual(speakingTurns(goal, "full_time", []), ["professional", "witty"]);
  assert.deepEqual(speakingTurns(goal, "post_match", []), ["analytics", "professional", "witty"]);
  assert.deepEqual(speakingTurns({ ...goal, event: "news" }, "interval", []), ["analytics", "professional", "witty"]);
  assert.deepEqual(speakingTurns(story(sample(15, 0, 0), null, [], "interval"), "interval", []), ["witty"]);
  assert.deepEqual(speakingTurns(story(sample(10, 1, 0), null, [], "interval"), "interval", []), ["analytics", "professional", "witty"]);
});

test("fallbacks vary without inventing forfeits, winners, price moves or history", () => {
  const equalizer = story(sample(12, 2, 2), sample(11, 1, 2));
  const first = fallbackLine(equalizer, "witty", []);
  assert.notEqual(fallbackLine(equalizer, "witty", [first]), first);
  assert.match(first, /Dee/);
  assert.equal(first.includes("Back level"), false);
  const forfeit = story(sample(60, 0, 3, null, null), sample(59, 2, 0), [], "full_time", true);
  assert.match(fallbackLine(forfeit, "professional", []), /AAPL wins by forfeit/);
});

test("model cannot rewrite verified facts or borrow numeric and history claims", () => {
  const facts = story(sample(12, 2, 2, 25, 25), sample(11, 1, 2));
  const valid = validateLeagueOutput(JSON.stringify({ factId: "primary", colour: "Put the confetti back in its bag." }), facts, "professional", []);
  assert.match(valid.line!, /NVDA 2-2 AAPL/);
  for (const colour of ["NVDA has led throughout.", "Apple has led all game.", "Dee: What a match!", "A two goal lead!", "Ora: It's over.", "That is 12 percent.", "A hundred reasons to celebrate.", "That was \u0662 percent.", "Buy now.", "They have always been ahead.", "The comeback is complete.", "Earnings reports caused that."]) {
    assert.equal(validateLeagueOutput(JSON.stringify({ factId: "primary", colour }), facts, "witty", []).line, null, colour);
  }
  assert.equal(validateLeagueOutput(JSON.stringify({ factId: "inventedWinner", colour: "What a scene." }), facts, "professional", []).line, null);
  assert.equal(validateLeagueOutput(JSON.stringify({ factId: "moveA", colour: "What a scene." }), facts, "professional", []).line, null);
  assert.equal(validateLeagueOutput("NVDA wins 3-0!", facts, "professional", []).line, null);
  assert.equal(validateLeagueOutput(JSON.stringify({ factId: "primary", colour: "Put the confetti back in its bag." }), facts, "professional", [valid.line!]).line, null);
});

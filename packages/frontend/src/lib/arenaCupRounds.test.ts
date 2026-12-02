import assert from "node:assert/strict";
import test from "node:test";
import { cupBracketRoundLabel } from "./arenaCupRounds";

test("a partially created bracket keeps its real stage, including round of 16", () => {
  assert.equal(cupBracketRoundLabel({ round: 0, roundId: "R16", ties: [] }, 16), "Round of 16");
  assert.equal(cupBracketRoundLabel({ round: 0, roundId: "SF", ties: [] }, 32), "Semi-final");
  assert.equal(cupBracketRoundLabel({ round: 0, roundId: "F", ties: [] }, 32), "Final");
});

test("older responses use tie identifiers or full bracket size, never the number of loaded rounds", () => {
  assert.equal(cupBracketRoundLabel({ round: 0, ties: [{ round: "R16" }] }), "Round of 16");
  assert.equal(cupBracketRoundLabel({ round: 0, ties: [] }, 32), "Round of 32");
  assert.equal(cupBracketRoundLabel({ round: 0, ties: [] }, 16), "Round of 16");
  assert.equal(cupBracketRoundLabel({ round: 1, ties: [] }, 16), "Quarter-final");
  assert.equal(cupBracketRoundLabel({ round: 2, ties: [] }, 16), "Semi-final");
  assert.equal(cupBracketRoundLabel({ round: 3, ties: [] }, 16), "Final");
  assert.equal(cupBracketRoundLabel({ round: 0, ties: [] }, 8), "Quarter-final");
  assert.equal(cupBracketRoundLabel({ round: 0, ties: [] }), "Round 1");
});

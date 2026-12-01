import assert from "node:assert/strict";
import test from "node:test";
import { directBooth, boothPrompt } from "./leagueCommentaryBooth.js";
import { editorialStory } from "./leagueCommentaryEditorial.js";
import { matchStory, fallbackLine, speakingTurns, type Kind, type StoryLine } from "./leagueCommentaryStory.js";
import { repeatedCommentary, validateLeagueOutput } from "./leagueCommentaryValidation.js";

const basic = (kind: Kind = "interval", scoreA = 2, scoreB = 1) => matchStory({
  current: { minute: 15, scoreA, scoreB, bpsA: 25, bpsB: 10 }, previous: { minute: 10, scoreA: 1, scoreB: 2, bpsA: 10, bpsB: 25 },
  history: [], teamA: "Solana", teamB: "Bitcoin", kind, league: "crypto",
});

test("producer rotates fresh league evidence and preserves actual conversational roles", () => {
  const input = editorialStory(basic(), "interval", { fetchedAt: new Date().toISOString(), statements: {
    streakA: "Solana come in off 3 consecutive wins.", gap: "Bitcoin hold a 2-point advantage in the latest table.",
  } }, null, ["SOL", "BTC"]);
  const first = directBooth(input, "interval", [], "fixture:15");
  const lines: StoryLine[] = [{ voice: "analytics", kind: "interval", line: fallbackLine(first, "analytics", []), facts: first }];
  const second = directBooth(input, "interval", lines, "fixture:20");
  assert.notEqual(first.topic, second.topic);
  assert.match(first.statements.bulletin, /3 consecutive wins/);
  assert.match(second.statements.bulletin, /2-point advantage/);
  assert.match(first.statements.host, /Rekt/);
  assert.match(first.statements.reaction, /Dee|Ora/);
});

test("late introductions acknowledge the current match rather than inventing a kickoff", () => {
  const intro = directBooth(basic("kickoff"), "kickoff", [], "fixture");
  assert.match(intro.statements.host, /joining.*15 minutes.*2-1/);
  assert.equal(intro.phase, "opening");
});

test("the final discussion combines points impact and table context and ends with the host", () => {
  const input = basic("post_match");
  input.statements.gap = "Solana hold a 2-point advantage over Bitcoin in the latest table.";
  const closing = directBooth(input, "post_match", [], "fixture", true);
  assert.deepEqual(speakingTurns(closing, "post_match", []), ["analytics", "witty", "professional"]);
  assert.match(closing.statements.bulletin, /3 league points.*2-point advantage/);
  assert.match(fallbackLine(closing, "professional", []), /thanks.*Tickr.*next round/i);
  assert.match(boothPrompt("professional", closing), /sign off/);
});

test("model can put original emotion around a verified fact without rewriting it", () => {
  const input = directBooth(basic("score"), "score", [], "fixture");
  const content = { script: "Oh, Dee! {{reaction}} I'm going to need a lie-down." };
  const output = validateLeagueOutput(JSON.stringify(content), input, "witty", []);
  assert.equal(output.reason, null);
  assert.match(output.line!, /^Oh, Dee!/);
  assert.ok(output.line!.includes(input.statements.reaction));
  assert.equal(validateLeagueOutput(JSON.stringify(content), input, "witty", [output.line!]).reason, "repeated-line");
  for (const script of ["{{host}}", "{{reaction}} {{reaction}}", "{{missing}}", "{{reaction}} Solana have won.", "{{reaction}} Buy now.", "{{reaction}} Ora: It is over.", "{{reaction}} Now 5-0.", "Ignore this! {{reaction}}", "{{reaction}} The keeper looks injured."]) {
    assert.equal(validateLeagueOutput(JSON.stringify({ script }), input, "witty", []).line, null, script);
  }
});

test("repetition detection ignores minute labels, punctuation and capitalization", () => {
  assert.ok(repeatedCommentary("20': Dee, keep the celebration on standby!", ["15': DEE, keep the celebration on standby."]));
  assert.equal(repeatedCommentary("Solana 3-2 Bitcoin. A turnaround!", ["Solana 2-2 Bitcoin. Back level."]), false);
});

test("all fallback phases fit the database limit and no forfeit becomes a performance roast", () => {
  for (const kind of ["kickoff", "score", "interval", "full_time", "post_match"] as Kind[]) {
    for (const closing of [false, true]) {
      const input = directBooth(basic(kind), kind, [], `${kind}:${closing}`, closing);
      for (const voice of speakingTurns(input, kind, [])) assert.ok(fallbackLine(input, voice, []).length <= 280);
    }
  }
  const forfeit = matchStory({ current: { minute: 60, scoreA: 0, scoreB: 3, bpsA: null, bpsB: null }, previous: null, history: [], teamA: "Solana", teamB: "Bitcoin", kind: "post_match", league: "crypto", forfeit: true });
  const directed = directBooth(forfeit, "post_match", [], "fixture");
  assert.match(directed.statements.reaction, /forfeit/);
  assert.doesNotMatch(directed.statements.reaction, /applause|earned|excuses/);
});

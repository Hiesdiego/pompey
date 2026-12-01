export type Voice = "professional" | "witty" | "analytics";
export type Kind = "kickoff" | "score" | "interval" | "full_time" | "post_match";
export type MatchEvent = "kickoff" | "goal" | "equalizer" | "lead_change" | "comeback" | "score_reduction" | "pressure" | "stalemate" | "pulse" | "forfeit" | "full_time" | "momentum" | "news" | "analysis";
export interface Observation { minute: number; scoreA: number; scoreB: number; bpsA: number | null; bpsB: number | null }
export interface Story {
  current: Observation;
  previous: Observation | null;
  event: MatchEvent;
  teamA: string;
  teamB: string;
  statements: Record<string, string>;
  holding?: boolean;
  announced?: Observation;
  symbols?: string[];
  sources?: { label: string; url: string; publishedAt?: string }[];
  newsUrl?: string;
  phase?: "opening" | "live" | "review" | "closing";
  topic?: string;
  emotion?: "welcoming" | "electric" | "tense" | "reflective" | "measured";
  turnFacts?: Partial<Record<Voice, string[]>>;
}
export interface StoryLine { id?: string; voice: Voice; kind: Kind; line?: string; minute?: number | null; event?: MatchEvent | null; facts?: Story | null }
export const voices: Voice[] = ["professional", "witty", "analytics"];
export const names = { professional: "Dee", witty: "Rekt", analytics: "Ora" };
const leader = (s: Observation) => Math.sign(s.scoreA - s.scoreB);
const pct = (bps: number) => `${bps > 0 ? "+" : ""}${(bps / 100).toFixed(2)}%`;

/** Next outward band, exactly matching the integer bps scoring rules. */
export function nextBand(bps: number, league: "stocks" | "crypto") {
  const magnitude = Math.abs(bps);
  const next = league === "crypto" ? Math.floor((magnitude + 25) / 50) * 50 + 25
    : [10, 25, 75, 150, 300, 600].find((edge) => edge > magnitude) ?? 600 + (Math.floor((magnitude - 600) / 300) + 1) * 300;
  return { target: bps < 0 ? -next : next, distance: next - magnitude };
}

export function matchStory(input: {
  current: Observation; history: Observation[]; previous: Observation | null;
  teamA: string; teamB: string; league: "stocks" | "crypto"; kind: Kind; forfeit?: boolean; holding?: boolean; acceptedHistory?: Observation[];
}): Story {
  const { current: c, previous: p, teamA: a, teamB: b, history, kind, league } = input;
  const board = `${a} ${c.scoreA}-${c.scoreB} ${b}`;
  const leading = leader(c) > 0 ? a : b;
  const scoreHistory = input.acceptedHistory ?? history;
  let event: MatchEvent = kind === "kickoff" ? "kickoff" : kind === "full_time" ? input.forfeit ? "forfeit" : "full_time" : "pulse";
  if (kind === "score" && p) {
    event = c.scoreA < p.scoreA || c.scoreB < p.scoreB ? "score_reduction"
      : leader(c) === 0 && leader(p) !== 0 ? "equalizer"
      : leader(c) !== 0 && leader(p) === -leader(c) ? "lead_change"
      : leader(c) !== 0 && scoreHistory.some((s) => leader(s) === -leader(c)) && leader(p) === 0 ? "comeback" : "goal";
  }
  if (kind === "interval") {
    const near = [c.bpsA, c.bpsB].some((bps) => bps !== null && nextBand(bps, league).distance <= (league === "stocks" ? 3 : 5));
    event = near ? "pressure" : c.scoreA === c.scoreB ? "stalemate" : "pulse";
  }
  if (input.holding && kind !== "kickoff") event = "momentum";
  if (kind === "post_match") event = "analysis";
  const primary = event === "momentum" ? `The moves are still settling between ${a} and ${b}; let us watch the momentum before calling a goal.`
    : event === "analysis" ? `Looking back at ${board}, ${input.forfeit ? "the forfeit ruling decided the result" : leader(c) === 0 ? "neither side finished ahead on goals" : `${leading} finished ahead on the confirmed score`}.`
    : event === "kickoff" ? `Welcome to Tickr: ${a} against ${b}. I am Dee, with Rekt alongside and Ora at the numbers desk.`
    : event === "forfeit" ? `Full-time: ${board}. ${leading} wins by forfeit.`
    : event === "full_time" ? `Full-time: ${board}. ${leader(c) === 0 ? "The match finishes level." : `${leading} wins.`}`
    : event === "score_reduction" ? `${board}. The provisional score is reduced from ${p!.scoreA}-${p!.scoreB}.`
    : event === "equalizer" ? `${board}. Back level after ${p!.scoreA}-${p!.scoreB}.`
    : event === "lead_change" ? `${board}. ${leading} takes the lead from the other side.`
    : event === "comeback" ? `${board}. ${leading} moves ahead after trailing earlier in our recorded observations.`
    : event === "goal" ? `${board}. The provisional score changes from ${p!.scoreA}-${p!.scoreB}.`
    : event === "stalemate" || leader(c) === 0 ? `${board}. Level at this observation.` : `${board}. ${leading} leads on the current score.`;
  const statements: Record<string, string> = { primary };
  if ((kind === "full_time" || kind === "post_match") && !input.forfeit) {
    if (c.bpsA !== null) statements.moveA = `${a} finishes ${pct(c.bpsA)} from kickoff.`;
    if (c.bpsB !== null) statements.moveB = `${b} finishes ${pct(c.bpsB)} from kickoff.`;
    let lastLeader = 0, reversals = 0;
    const observedScores = [...scoreHistory, c].filter((entry, index, all) => index === 0 || JSON.stringify(entry) !== JSON.stringify(all[index - 1]));
    for (const sample of observedScores) {
      const next = leader(sample);
      if (next && lastLeader && next !== lastLeader) reversals++;
      if (next) lastLeader = next;
    }
    statements.momentumSummary = `${reversals} lead reversals across ${observedScores.length} recorded observations. ${board} at full-time.`;
    const deficit = observedScores.find((sample) => leader(c) !== 0 && leader(sample) === -leader(c));
    statements.turningPoint = deficit ? `${leading} were behind ${deficit.scoreA}-${deficit.scoreB} at ${deficit.minute}' in our recorded action and finished ahead ${c.scoreA}-${c.scoreB}.`
      : reversals > 0 ? `We recorded ${reversals} changes of leader before the ${c.scoreA}-${c.scoreB} finish.`
      : leader(c) === 0 ? `The final word is a draw: ${board}. Our recorded action contains ${reversals} changes of leader.`
      : `${board} at the finish. No change of leader appears in our recorded action; that doesn't cover gaps in observation.`;
  }
  if (kind !== "full_time" && kind !== "post_match") {
    for (const [side, team, other, bps] of [["A", a, b, c.bpsA], ["B", b, a, c.bpsB]] as const) {
      if (bps === null) continue;
      statements[`move${side}`] = `${team} is ${pct(bps)} from kickoff.`;
      const band = nextBand(bps, league);
      statements[`band${side}`] = `${team}'s next ${bps < 0 ? "downward" : "upward"} scoring band is ${pct(band.target)} from kickoff; it adds a goal for ${bps < 0 ? other : team}.`;
    }
    const baseline = [...history].reverse().find((s) => s.minute <= c.minute - 5 && s.minute >= c.minute - 12);
    if (baseline) {
      if (baseline.bpsA !== null && c.bpsA !== null) statements.momentumA = `${a}'s kickoff-relative move changed by ${((c.bpsA - baseline.bpsA) / 100).toFixed(2)} percentage points since ${baseline.minute}'.`;
      if (baseline.bpsB !== null && c.bpsB !== null) statements.momentumB = `${b}'s kickoff-relative move changed by ${((c.bpsB - baseline.bpsB) / 100).toFixed(2)} percentage points since ${baseline.minute}'.`;
    }
  }
  const earlier = scoreHistory.find((s) => leader(c) !== 0 && leader(s) === -leader(c));
  if (earlier && event !== "forfeit") statements.history = `${leading} trailed ${earlier.scoreA}-${earlier.scoreB} at our ${earlier.minute}' observation; ${board} now.`;
  if (input.holding) {
    // Unstable scores must not leak through a secondary approved statement.
    delete statements.history;
    delete statements.bandA; delete statements.bandB;
  }
  if (kind === "post_match") {
    statements.review = input.forfeit ? `The ${c.scoreA}-${c.scoreB} result came from a forfeit. It is not a measure of normal price performance.`
      : `${a} finished with ${c.scoreA} goals and ${b} with ${c.scoreB}. ${earlier ? `${leading} had to recover from the earlier deficit we recorded.` : "That is the confirmed outcome; the live score remained provisional until settlement."}`;
  }
  statements.stakes = kind === "full_time" || kind === "post_match"
    ? leader(c) === 0 ? `The draw earns ${a} and ${b} a league point each.` : `${leading} earn 3 league points from this result; ${leader(c) > 0 ? b : a} take none.`
    : leader(c) === 0 ? `If this provisional score holds, ${a} and ${b} would take a league point each.` : `If this provisional score holds, ${leading} would take 3 league points.`;
  statements.welcomeTake = `Good to be here, Dee. ${a} and ${b} should give us plenty to talk about.`;
  statements.take = event === "score_reduction" ? "Dee, that is why we keep a little patience with the live calls."
    : input.holding ? "Dee, I would let this move breathe before reaching for a celebration."
    : event === "full_time" || event === "forfeit" ? "Dee, that settles the result. Let us look at how we got here."
    : event === "equalizer" ? "Dee, that has changed the feel of the contest."
    : event === "comeback" || event === "lead_change" ? "Dee, there is plenty to discuss after that turn."
    : "My take, Dee: there is more to watch here than the scoreboard alone.";
  statements.reviewTake = input.forfeit ? "Dee, the ruling matters here. I would not dress a forfeit up as a price-performance victory."
    : leader(c) === 0 ? "Dee, neither side finished ahead on goals. I would separate that settled result from the changing picture we watched live."
    : `Dee, the confirmed margin was ${Math.abs(c.scoreA - c.scoreB)} goals. ${earlier ? "The recovery we recorded is the part I would take away." : "That is a better basis for the verdict than any fleeting live move."}`;
  return { current: c, previous: p, event, teamA: a, teamB: b, statements, holding: !!input.holding, announced: input.holding && p ? p : c };
}

/** Dee hosts; Rekt reacts or offers a quiet take; Ora supplies bulletins. */
export function speakingTurns(story: Story, kind: Kind, _lines: StoryLine[]): Voice[] {
  if (story.phase === "closing") return ["analytics", "witty", "professional"];
  if (story.turnFacts && kind === "interval") return ["analytics", "professional", "witty"];
  if (kind === "post_match" || story.event === "news") return ["analytics", "professional", "witty"];
  if (kind === "kickoff" || kind === "full_time" || kind === "score") return ["professional", "witty"];
  if (story.holding || story.event === "pressure" || story.current.minute % 10 < 5) return ["analytics", "professional", "witty"];
  if (Math.floor(story.current.minute / 5) % 3 === 0) return ["witty"];
  return ["professional", "witty"];
}

const colour: Record<MatchEvent, string[]> = {
  kickoff: ["Settle in and enjoy the match.", "Good to have you with us.", "Let us see how this develops."],
  goal: ["That is the moment we were watching for.", "Let us stay with this.", "There is plenty of time to respond."],
  equalizer: ["This contest has a different feel now.", "Let us see what follows.", "There is plenty to watch from here."],
  lead_change: ["A real turn in the contest.", "Let us stay close to this.", "That changes the conversation."],
  comeback: ["That has made this interesting.", "We have a different conversation now.", "Let us see how they handle it."],
  score_reduction: ["That patience with the call matters.", "We will keep following the moves.", "Let us give the prices room to settle."],
  pressure: ["Something worth watching closely.", "Let us stay with the price action.", "There is useful context there."],
  stalemate: ["This is a good time to look beyond the headline score.", "There is plenty left to discuss.", "Let us watch how the next spell develops."],
  pulse: ["That is useful context.", "Let us keep watching.", "A detail worth keeping in mind."],
  forfeit: ["The ruling is important context here.", "We will break that down in the analysis.", "That is how the result was decided."],
  full_time: ["We will take a closer look at it now.", "Time to reflect on the match.", "Let us look back at what happened."],
  momentum: ["Let us give the move a little room.", "There is no need to rush the call.", "We will keep watching how this develops."],
  news: ["Worth keeping in mind.", "We will keep that in perspective.", "Useful context for the conversation."],
  analysis: ["That is my takeaway from this one.", "Plenty to discuss as we look ahead.", "Thank you for following along with us."],
};

export function factChoices(story: Story, voice: Voice, recent: string[] = []): string[] {
  const directed = story.turnFacts?.[voice]?.filter((id) => !!story.statements[id]);
  if (directed?.length) return directed;
  const keys = Object.keys(story.statements);
  const fresh = (ids: string[]) => {
    const unseen = ids.filter((id) => !recent.some((line) => line.includes(story.statements[id])));
    return unseen.length ? unseen : ids;
  };
  if (story.event === "news") return voice === "analytics" ? ["news"] : [voice === "professional" ? "newsReaction" : "newsTake"];
  if (story.event === "kickoff") return voice === "professional" ? ["primary"] : ["welcomeTake"];
  if (story.event === "analysis") {
    const analytics = keys.filter((key) => /^(move|momentum|standing|form|past)/.test(key));
    return voice === "analytics" && analytics.length ? fresh(analytics) : [voice === "witty" ? "reviewTake" : "review"];
  }
  if (voice === "professional") return [story.statements.hostReaction ? "hostReaction" : "primary"];
  if (voice === "witty") return ["take"];
  const analytics = keys.filter((key) => /^(move|band|momentum|standing|form|past|campaign)/.test(key));
  return analytics.length ? fresh(analytics) : ["primary"];
}

export function fallbackLine(story: Story, voice: Voice, recent: string[], variant = 0) {
  const choices = factChoices(story, voice, recent);
  if (story.turnFacts?.[voice]?.length) return story.statements[choices[variant % choices.length]];
  const start = (variant + voices.indexOf(voice)) % choices.length;
  const prefix = story.event === "full_time" || story.event === "forfeit" || story.event === "analysis" ? "" : `${story.current.minute}': `;
  if (voice === "analytics") return `${prefix}${story.statements[choices[start]]}`.slice(0, 280);
  for (let offset = 0; offset < colour[story.event].length * choices.length; offset++) {
    const fact = story.statements[choices[(start + Math.floor(offset / 3)) % choices.length]];
    const aside = colour[story.event][(variant + voices.indexOf(voice) + offset) % 3];
    const line = `${prefix}${fact} ${aside}`;
    if (line.length <= 280 && !recent.some((prior) => prior.includes(aside))) return line;
  }
  return `${prefix}${story.statements[choices[start]]}`.slice(0, 280);
}

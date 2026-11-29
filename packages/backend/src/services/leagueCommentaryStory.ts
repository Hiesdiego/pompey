export type Voice = "professional" | "witty" | "analytics";
export type Kind = "kickoff" | "score" | "interval" | "full_time";
export type MatchEvent = "kickoff" | "goal" | "equalizer" | "lead_change" | "comeback" | "score_reduction" | "pressure" | "stalemate" | "pulse" | "forfeit" | "full_time";
export interface Observation { minute: number; scoreA: number; scoreB: number; bpsA: number | null; bpsB: number | null }
export interface Story {
  current: Observation;
  previous: Observation | null;
  event: MatchEvent;
  teamA: string;
  teamB: string;
  statements: Record<string, string>;
}
export interface StoryLine { id?: string; voice: Voice; kind: Kind; minute?: number | null; event?: MatchEvent | null; facts?: Story | null }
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
  teamA: string; teamB: string; league: "stocks" | "crypto"; kind: Kind; forfeit?: boolean;
}): Story {
  const { current: c, previous: p, teamA: a, teamB: b, history, kind, league } = input;
  const board = `${a} ${c.scoreA}-${c.scoreB} ${b}`;
  const leading = leader(c) > 0 ? a : b;
  let event: MatchEvent = kind === "kickoff" ? "kickoff" : kind === "full_time" ? input.forfeit ? "forfeit" : "full_time" : "pulse";
  if (kind === "score" && p) {
    event = c.scoreA < p.scoreA || c.scoreB < p.scoreB ? "score_reduction"
      : leader(c) === 0 && leader(p) !== 0 ? "equalizer"
      : leader(c) !== 0 && leader(p) === -leader(c) ? "lead_change"
      : leader(c) !== 0 && history.some((s) => leader(s) === -leader(c)) && leader(p) === 0 ? "comeback" : "goal";
  }
  if (kind === "interval") {
    const near = [c.bpsA, c.bpsB].some((bps) => bps !== null && nextBand(bps, league).distance <= (league === "stocks" ? 3 : 5));
    event = near ? "pressure" : c.scoreA === c.scoreB ? "stalemate" : "pulse";
  }
  const primary = event === "kickoff" ? `${board}. The booth joins the live match.`
    : event === "forfeit" ? `Full-time: ${board}. ${leading} wins by forfeit.`
    : event === "full_time" ? `Full-time: ${board}. ${leader(c) === 0 ? "The match finishes level." : `${leading} wins.`}`
    : event === "score_reduction" ? `${board}. The provisional score is reduced from ${p!.scoreA}-${p!.scoreB}.`
    : event === "equalizer" ? `${board}. Back level after ${p!.scoreA}-${p!.scoreB}.`
    : event === "lead_change" ? `${board}. ${leading} takes the lead from the other side.`
    : event === "comeback" ? `${board}. ${leading} moves ahead after trailing earlier in our recorded observations.`
    : event === "goal" ? `${board}. The provisional score changes from ${p!.scoreA}-${p!.scoreB}.`
    : event === "stalemate" || leader(c) === 0 ? `${board}. Level at this observation.` : `${board}. ${leading} leads on the current score.`;
  const statements: Record<string, string> = { primary };
  if (kind === "full_time" && !input.forfeit) {
    if (c.bpsA !== null) statements.moveA = `${a} finishes ${pct(c.bpsA)} from kickoff.`;
    if (c.bpsB !== null) statements.moveB = `${b} finishes ${pct(c.bpsB)} from kickoff.`;
    let lastLeader = 0, reversals = 0;
    for (const sample of [...history, c]) {
      const next = leader(sample);
      if (next && lastLeader && next !== lastLeader) reversals++;
      if (next) lastLeader = next;
    }
    statements.momentumSummary = `${reversals} lead reversals across ${history.length + 1} recorded observations. ${board} at full-time.`;
  }
  if (kind !== "full_time") {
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
  const earlier = history.find((s) => leader(c) !== 0 && leader(s) === -leader(c));
  if (earlier && event !== "forfeit") statements.history = `${leading} trailed ${earlier.scoreA}-${earlier.scoreB} at our ${earlier.minute}' observation; ${board} now.`;
  return { current: c, previous: p, event, teamA: a, teamB: b, statements };
}

/** Everyone opens and closes; ordinary moments use one or two relevant voices. */
export function speakingTurns(story: Story, kind: Kind, lines: StoryLine[]): Voice[] {
  if (kind === "kickoff" || kind === "full_time") return [...voices];
  if (story.event === "score_reduction") return ["professional", "analytics"];
  if (["equalizer", "lead_change", "comeback"].includes(story.event)) return ["professional", "witty"];
  if (kind === "score") {
    const lastScore = [...lines].reverse().find((l) => l.kind === "score");
    const prefix = lastScore?.id?.slice(0, lastScore.id.lastIndexOf(":") + 1);
    const lastLead = lastScore && lines.find((l) => l.kind === "score" && (prefix ? l.id?.startsWith(prefix) : l.minute === lastScore.minute))?.voice;
    return lastLead === "witty" ? ["professional", "analytics"] : ["witty", "professional"];
  }
  if (story.event === "pressure") return ["analytics", "professional"];
  if (story.event === "stalemate") return Math.floor(story.current.minute / 5) % 2 ? ["witty"] : ["analytics"];
  return ["analytics"];
}

const colour: Record<MatchEvent, string[]> = {
  kickoff: ["Headsets on. Let's see what the charts bring.", "The dugout has acquired a spreadsheet.", "Opening observations, no crystal ball required."],
  goal: ["The scoreboard has something to say.", "Someone tell the dugout to sit back down.", "That should wake the commentary box."],
  equalizer: ["Put the victory speech back in the drawer.", "The celebrations needed an eraser.", "Comfort has left the dugout."],
  lead_change: ["The dugout seating plan needs a rewrite.", "Hold that victory speech.", "The plot has developed opinions."],
  comeback: ["A useful reminder to keep the microphone on.", "The scriptwriters are earning their tea.", "Premature celebrations remain a dangerous hobby."],
  score_reduction: ["Pencils, please. These scoreboards need erasers.", "The chart has asked for a correction.", "Keep the confetti in its bag."],
  pressure: ["Eyes on the next scoring boundary.", "The scoreboard is keeping its options open.", "The margins deserve the microphone."],
  stalemate: ["The scoreboard is practising diplomacy.", "Even the dugout kettle sounds dramatic.", "Patience is doing the commentary warm-up."],
  pulse: ["A moment for the numbers desk.", "The spreadsheet has requested airtime.", "The quieter details deserve a look."],
  forfeit: ["A result with a rulebook explanation.", "The rulebook gets the closing microphone.", "The verdict needs that context."],
  full_time: ["The result gets the final word.", "The dugout can finally unplug the kettle.", "The closing numbers are on the board."],
};

export function factChoices(story: Story, voice: Voice): string[] {
  if (voice === "professional" || story.event === "forfeit") return ["primary"];
  const analytics = Object.keys(story.statements).filter((key) => /^(move|band|momentum)/.test(key));
  return voice === "analytics" && analytics.length ? analytics : ["primary", ...(story.statements.history ? ["history"] : [])];
}

export function fallbackLine(story: Story, voice: Voice, recent: string[], variant = 0) {
  const choices = factChoices(story, voice);
  const start = (story.current.minute + variant + voices.indexOf(voice)) % choices.length;
  const prefix = story.event === "full_time" || story.event === "forfeit" ? "" : `${story.current.minute}': `;
  for (let offset = 0; offset < colour[story.event].length * choices.length; offset++) {
    const fact = story.statements[choices[(start + Math.floor(offset / 3)) % choices.length]];
    const aside = colour[story.event][(variant + voices.indexOf(voice) + offset) % 3];
    const line = `${prefix}${fact} ${aside}`;
    if (line.length <= 280 && !recent.some((prior) => prior.includes(aside))) return line;
  }
  return `${prefix}${story.statements[choices[start]]}`.slice(0, 280);
}

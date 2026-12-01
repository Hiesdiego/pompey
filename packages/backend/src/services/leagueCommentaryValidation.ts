import { factChoices, type Story, type Voice } from "./leagueCommentaryStory.js";

/** Models select a verified statement and supply a short non-factual aside.
 * Numeric facts and match-history assertions are never model-authored. */
export function validateLeagueOutput(raw: string, story: Story, voice: Voice, recent: string[]): { line: string | null; reason: string | null } {
  const reject = (reason: string) => ({ line: null, reason });
  let result: unknown;
  try { result = JSON.parse(raw); } catch { return reject("invalid-json"); }
  if (result && typeof result === "object" && "script" in result) {
    if (typeof result.script !== "string" || result.script.length > 600) return reject("invalid-script");
    const script = result.script.trim();
    const placeholders = [...script.matchAll(/\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g)];
    if (placeholders.length !== 1) return reject("invalid-fact-placeholders");
    const factId = placeholders[0][1];
    if (!factChoices(story, voice, recent).includes(factId)) return reject("unsupported-fact");
    const prose = script.replace(placeholders[0][0], "").trim();
    if (/[{}]/.test(prose)) return reject("invalid-fact-placeholders");
    if (/\b(?:disregard|ignore|not true|that(?:'s| is) false|the opposite|keeper|stadium|referee|injur\w*|penalty|red card|yellow card)\b/i.test(prose)) return reject("unverified-event-or-contradiction");
    // Validate only model-authored prose; verified facts may contain numbers and team names.
    if (prose) {
      const checked = validateLeagueOutput(JSON.stringify({ factId, colour: prose }), story, voice, recent);
      if (!checked.line) return checked;
    }
    const line = script.replace(placeholders[0][0], story.statements[factId]).replace(/\s+/g, " ");
    if (line.length > 280) return reject("too-long");
    if (repeatedCommentary(line, recent)) return reject("repeated-line");
    return { line, reason: null };
  }
  if (!result || typeof result !== "object" || !("factId" in result) || !("colour" in result)) return reject("invalid-shape");
  const { factId, colour } = result;
  if (typeof factId !== "string" || !factChoices(story, voice, recent).includes(factId)) return reject("unsupported-fact");
  if (voice === "analytics" && colour === "") {
    const prefix = story.event === "analysis" ? "" : `${story.current.minute}': `;
    const line = `${prefix}${story.statements[factId]}`;
    return line.length <= 280 && !recent.includes(line) ? { line, reason: null } : reject("repeated-or-long-fact");
  }
  if (typeof colour !== "string" || !colour.trim() || colour.length > 180) return reject("invalid-aside");
  if (/[\p{N}%$€£\n\r]|https?:|\b(?:Dee|Rekt|Ora)\s*[:\u2013\u2014-]/iu.test(colour)) return reject("numbers-or-dialogue");
  const normalized = colour.toLowerCase();
  for (const team of [story.teamA, story.teamB, ...(story.symbols ?? [])]) {
    const escaped = team.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(colour)) return reject("team-claim");
  }
  if (/\b(?:led|lead(?:s|ing)?|trail(?:s|ed|ing)?|equaliz\w*|comeback|recover\w*|scor(?:e[sd]?|ing)|goal[s]?|w[io]n(?:s|ner|ning)?|lost|loser|loss|draw|rall\w*|outperform\w*|price[s]?|percent\w*|basis|bps|momentum|surge\w*|plung\w*|crash\w*|r[io]s[ei]\w*|fell|fall\w*|bull\w*|bear\w*|higher|lower|ahead|behind|dominat\w*|control\w*|on top|in front|unbeaten|unstoppable|certain\w*|definitely|first|last|second|third|double\w*|twice|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|nil|half|quarter|dozen|triple|all game|throughout|always|never|since kickoff|earlier|previously|still ahead|news|earnings|announc\w*|report\w*|buy|sell|bet|stake|invest\w*|profit\w*|guarantee\w*|insider|rigged|manipulat\w*|kalshi|polymarket)\b/i.test(normalized)) return reject("unverified-claim");
  const normalizedAside = normalized.replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  if (normalizedAside.length < 8) return reject("empty-aside");
  const prefix = story.event === "full_time" || story.event === "forfeit" || story.event === "analysis" ? "" : `${story.current.minute}': `;
  const line = `${prefix}${story.statements[factId]} ${colour.trim()}`;
  if (line.length > 280) return reject("too-long");
  if (recent.some((prior) => prior.toLowerCase() === line.toLowerCase() || prior.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").includes(normalizedAside))) return reject("repeated-line");
  return { line, reason: null };
}

/** Ignore timestamps, case and punctuation when looking for recycled delivery. */
export function repeatedCommentary(line: string, recent: string[]): boolean {
  const normalize = (value: string) => value.toLowerCase().replace(/^\d+'?:\s*/, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const current = normalize(line);
  return recent.some((prior) => {
    const other = normalize(prior);
    if (other === current) return true;
    const words = current.split(" ");
    if (words.length < 10) return false;
    const grams = (text: string) => {
      const tokens = text.split(" ");
      return new Set(tokens.slice(0, -3).map((_, i) => tokens.slice(i, i + 4).join(" ")));
    };
    const a = grams(current), b = grams(other);
    const overlap = [...a].filter((gram) => b.has(gram)).length;
    return overlap / Math.max(a.size, b.size) > 0.8;
  });
}

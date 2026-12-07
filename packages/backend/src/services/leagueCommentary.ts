import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Address, PublicClient } from "viem";
import { scoreFromSnapshot, stockScoreFromSnapshot } from "@tickr/shared/matchScore";
import { logger } from "../lib/logger.js";
import { commentaryCompletion } from "./cupCommentaryGeneration.js";
import { matchStory, speakingTurns, fallbackLine, factChoices, voices, names, type Observation, type Story, type Voice, type Kind, type MatchEvent } from "./leagueCommentaryStory.js";
import { validateLeagueOutput, repeatedCommentary } from "./leagueCommentaryValidation.js";
import { directBooth, boothPrompt } from "./leagueCommentaryBooth.js";
import { drawCommentary, transferCommentary, type CommentaryFixture, type CommentarySlot } from "./leagueCommentarySelection.js";
import { relevantNews, newsIdentity, type LeagueContext, type NewsItem } from "./leagueCommentaryContext.js";
import { editorialStory } from "./leagueCommentaryEditorial.js";
import { heldScore, type GoalHold } from "./leagueCommentaryHold.js";

export interface LeagueCommentaryLine {
  id: string; voice: Voice; kind: Kind; line: string; tokensUsed: number; createdAt: string;
  minute: number | null; event: MatchEvent | null; facts: Story | null;
}
interface Fixture extends CommentaryFixture { homeTeamId: number; awayTeamId: number; kickoffRevealed: boolean }
interface Options {
  scope: string;
  league: "crypto" | "stocks";
  seasonId: bigint;
  oracle: Address;
  client: PublicClient;
  fixtures: () => Fixture[];
  scheduled: () => Map<bigint, number>;
  symbol: (id: number) => string;
  name?: (id: number) => string;
  context?: (home: number, away: number, fixtureId: bigint, refresh?: boolean) => Promise<LeagueContext>;
  news?: () => Promise<NewsItem[]>;
  now?: () => number;
  price: (id: number) => bigint;
  result?: (id: bigint) => Promise<[number, number] | { score: [number, number]; forfeit: boolean } | null>;
}
const snapshotAbi = [{ type: "function", name: "getSnapshot", stateMutability: "view", inputs: [{ name: "seasonId", type: "uint256" }, { name: "fixtureId", type: "uint256" }], outputs: [{ type: "tuple", components: [
  { name: "homeStart", type: "uint256" }, { name: "awayStart", type: "uint256" }, { name: "homeEnd", type: "uint256" }, { name: "awayEnd", type: "uint256" }, { name: "startSubmitted", type: "bool" }, { name: "endSubmitted", type: "bool" },
] }] }] as const;
function setting(name: string, fallback = "") { return process.env[`LEAGUE_${name}`] || process.env[name] || fallback; }

/** Separate scope per chain, registry, season and league; no fixture-id collisions. */
export class LeagueCommentary {
  private ready = false;
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private rightsPending: Promise<Set<string>> | null = null;
  private rightsCache: { signature: string; at: number; ids: Set<string> } | null = null;
  private dailyTokens = 0;
  private day = "";
  private readonly backoff = new Map<Voice, number>();
  private readonly linesCache = new Map<string, { at: number; lines: LeagueCommentaryLine[] }>();
  private readonly completed = new Set<string>();
  private readonly lineReads = new Map<string, Promise<LeagueCommentaryLine[]>>();
  private readonly observations = new Map<string, Observation[]>();
  private readonly goalHolds = new Map<string, GoalHold>();

  constructor(private readonly db: SupabaseClient | null, private readonly options: Options) {}

  async start() {
    if (!this.db) return;
    for (const [table, columns] of [["league_commentary_rounds", "scope"], ["league_commentary_lines", "scope,minute,event,facts,generation_source,rejection_reason"], ["league_commentary_observations", "scope"]]) {
      const { error } = await this.db.from(table).select(columns).limit(1);
      if (error) { logger.error("[LeagueCommentary] run backend/sql/league-commentary.sql", { error: error.message }); return; }
    }
    this.ready = true;
    this.timer = setInterval(() => void this.tick(), 30_000);
    void this.tick();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** Fixture directories may show cached badges while assignments reconcile. */
  cachedRights(): ReadonlySet<string> {
    void this.rights().catch(error => logger.warn("[LeagueCommentary] rights refresh failed", { scope: this.options.scope, error: String(error) }));
    return this.rightsCache?.ids ?? new Set<string>();
  }

  /** The same persisted assignment drives both API cards and generation. */
  async rights(): Promise<Set<string>> {
    if (!this.ready || !this.db) return new Set();
    if (this.rightsPending) return this.rightsPending;
    const fixtures = this.options.fixtures();
    const signature = fixtures.map((f) => `${f.fixtureId}:${!!f.voided}:${f.settled}`).join(",");
    if (this.rightsCache?.signature === signature) return this.rightsCache.ids;
    this.rightsPending = this.loadRights(fixtures).then((ids) => {
      this.rightsCache = { signature, at: Date.now(), ids }; return ids;
    }).finally(() => { this.rightsPending = null; });
    return this.rightsPending;
  }

  private async loadRights(fixtures: Fixture[]) {
    const ids = new Set<string>();
    const scheduled = this.options.scheduled();
    const rounds = new Map<number, Fixture[]>();
    for (const f of fixtures) {
      const group = rounds.get(f.matchdayIndex) ?? [];
      group.push({ ...f, kickoffMs: f.kickoffMs || scheduled.get(f.fixtureId) || 0 });
      rounds.set(f.matchdayIndex, group);
    }
    for (const [round, group] of rounds) {
      let reconciled = false;
      // Optimistic revision check also protects against a second backend instance.
      for (let attempt = 0; attempt < 3; attempt++) {
        const read = await this.db!.from("league_commentary_rounds").select("slots,revision").eq("scope", this.options.scope).eq("round", round).maybeSingle();
        if (read.error) throw read.error;
        if (!read.data) {
          // Do not retroactively award broadcasts to games which already ended.
          const slots = drawCommentary(group.filter((f) => f.kickoffMs === 0 || f.kickoffMs > Date.now()));
          if (!slots.length) { reconciled = true; break; }
          const write = await this.db!.from("league_commentary_rounds").insert({ scope: this.options.scope, round, slots });
          if (write.error && write.error.code !== "23505") throw write.error;
          continue;
        }
        const slots = read.data.slots as CommentarySlot[];
        const next = this.options.league === "stocks" ? transferCommentary(slots, group, Date.now()) : slots;
        if (JSON.stringify(slots) !== JSON.stringify(next)) {
          const write = await this.db!.from("league_commentary_rounds").update({ slots: next, revision: read.data.revision + 1 })
            .eq("scope", this.options.scope).eq("round", round).eq("revision", read.data.revision).select("round");
          if (write.error) throw write.error;
          if (!write.data?.length) continue;
        }
        for (const slot of next) if (slot.current && !group.find((f) => String(f.fixtureId) === slot.current)?.voided) ids.add(slot.current);
        reconciled = true;
        break;
      }
      if (!reconciled) throw new Error(`Broadcast rights changed concurrently for round ${round}`);
    }
    return ids;
  }

  async getLines(id: string): Promise<LeagueCommentaryLine[]> {
    if (!this.ready || !this.db) return [];
    const cached = this.linesCache.get(id);
    // Completed broadcasts are immutable. Live reads reconcile with other
    // instances once a minute; successful local publishes update this cache.
    if (cached && (this.completed.has(id) || Date.now() - cached.at < 60_000)) return cached.lines;
    const pending = this.lineReads.get(id);
    if (pending) return pending;
    const read = this.loadLines(id).finally(() => this.lineReads.delete(id));
    this.lineReads.set(id, read);
    return read;
  }

  private async loadLines(id: string): Promise<LeagueCommentaryLine[]> {
    const { data, error } = await this.db!.from("league_commentary_lines").select("event_id,voice,kind,line,tokens_used,created_at,minute,event,facts")
      .eq("scope", this.options.scope).eq("fixture_id", id).order("created_at", { ascending: true });
    if (error) throw error;
    const lines = (data ?? []).map((r) => ({ id: r.event_id, voice: r.voice as Voice, kind: r.kind as Kind, line: r.line, tokensUsed: r.tokens_used, createdAt: r.created_at, minute: r.minute ?? null, event: (r.event ?? null) as MatchEvent | null, facts: (r.facts ?? null) as Story | null }));
    this.linesCache.set(id, { at: Date.now(), lines });
    if (lines.some((l) => l.kind === "post_match" && l.facts?.phase === "closing" && l.voice === "professional")) {
      this.completed.add(id);
      this.observations.delete(id);
    }
    return lines;
  }

  /** Keep the producer's history/context off the frequently polled public feed. */
  async getFeed(id: string) {
    const lines = await this.getLines(id);
    return lines.map((line, index) => ({ id: line.id, voice: line.voice, kind: line.kind,
      line: line.line, tokensUsed: line.tokensUsed, createdAt: line.createdAt, minute: line.minute, event: line.event,
      phase: line.facts?.phase ?? null, topic: line.facts?.topic ?? null, emotion: line.facts?.emotion ?? null,
      replyTo: index > 0 && lines[index - 1].id.slice(0, lines[index - 1].id.lastIndexOf(":")) === line.id.slice(0, line.id.lastIndexOf(":")) ? names[lines[index - 1].voice] : null,
      broadcastComplete: line.kind === "post_match" && line.facts?.phase === "closing" && line.voice === "professional",
      sources: line.event === "news" || line.facts?.statements.campaign && line.line.includes(line.facts.statements.campaign) ? line.facts?.sources ?? [] : [] }));
  }

  async tick() {
    if (this.busy || !this.ready) return;
    this.busy = true;
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (today !== this.day) {
        const { data, error } = await this.db!.from("league_commentary_lines").select("tokens_used").eq("scope", this.options.scope).gte("created_at", `${today}T00:00:00Z`);
        if (error) throw error;
        this.dailyTokens = (data ?? []).reduce((n, r) => n + r.tokens_used, 0); this.day = today;
      }
      const rights = await this.rights();
      for (const f of this.options.fixtures()) {
        if (this.completed.has(String(f.fixtureId))) continue;
        if (!rights.has(String(f.fixtureId)) || f.voided || !f.kickoffRevealed || Date.now() < f.kickoffMs) continue;
        try { await this.observe(f); }
        catch (error) { logger.warn("[LeagueCommentary] observation failed", { scope: this.options.scope, id: String(f.fixtureId), error: String(error) }); }
      }
    } catch (error) { logger.warn("[LeagueCommentary] tick failed", { error: String(error) }); }
    finally { this.busy = false; }
  }

  private async observe(f: Fixture) {
    const id = String(f.fixtureId);
    const lines = await this.getLines(id);
    if (lines.some((l) => l.kind === "post_match" && l.facts?.phase === "closing" && l.voice === "professional")) return;
    const last = lines.at(-1);
    if (last?.facts) {
      const prefix = last.id.slice(0, last.id.lastIndexOf(":") + 1);
      const turns = speakingTurns(last.facts, last.kind, lines.filter((l) => !l.id.startsWith(prefix)));
      const missing = turns.filter((voice) => !lines.some((l) => l.id === `${prefix}${voice}`));
      if (missing.length) {
        const before = lines.length;
        for (const voice of missing) await this.publish(id, `${prefix}${voice}`, last.kind, voice, last.facts, lines);
        // Continue recording observations when the optional feed is full.
        if ((lines.length > before && !f.settled) || last.kind === "post_match") return;
      }
    }
    let samples = this.observations.get(id);
    if (!samples) {
      const historyRead = await this.db!.from("league_commentary_observations").select("minute,score_a,score_b,bps_a,bps_b")
        .eq("scope", this.options.scope).eq("fixture_id", id).order("minute", { ascending: true });
      if (historyRead.error) throw historyRead.error;
      samples = (historyRead.data ?? []).map((r) => ({ minute: r.minute, scoreA: r.score_a, scoreB: r.score_b, bpsA: r.bps_a, bpsB: r.bps_b }));
      this.observations.set(id, samples);
    }
    // Published events preserve swings within a minute; minute samples fill quiet gaps.
    const history = [...lines.flatMap((l) => l.facts ? [l.facts.current] : []), ...samples]
      .sort((a, b) => a.minute - b.minute).filter((entry, index, all) => index === 0 || JSON.stringify(entry) !== JSON.stringify(all[index - 1]));
    const snap = await this.options.client.readContract({ address: this.options.oracle, abi: snapshotAbi, functionName: "getSnapshot", args: [this.options.seasonId, f.fixtureId] });
    let score: [number, number];
    let bpsA: number | null = null, bpsB: number | null = null, forfeit = false;
    if (f.settled && this.options.result) {
      const result = await this.options.result(f.fixtureId);
      if (!result) return;
      score = Array.isArray(result) ? result : result.score;
      forfeit = !Array.isArray(result) && result.forfeit;
      if (!forfeit && snap.endSubmitted && snap.homeStart > 0n && snap.awayStart > 0n) {
        bpsA = Number(((snap.homeEnd - snap.homeStart) * 10_000n) / snap.homeStart);
        bpsB = Number(((snap.awayEnd - snap.awayStart) * 10_000n) / snap.awayStart);
      }
    } else {
      if (!snap.startSubmitted || snap.homeStart <= 0n || snap.awayStart <= 0n) return;
      if (f.settled && !snap.endSubmitted) return;
      if (!snap.endSubmitted && Date.now() >= f.matchEndMs) return;
      const a = snap.endSubmitted ? snap.homeEnd : this.options.price(f.homeTeamId);
      const b = snap.endSubmitted ? snap.awayEnd : this.options.price(f.awayTeamId);
      if (a <= 0n || b <= 0n) return;
      score = (this.options.league === "stocks" ? stockScoreFromSnapshot : scoreFromSnapshot)(snap.homeStart, snap.awayStart, a, b);
      bpsA = Number(((a - snap.homeStart) * 10_000n) / snap.homeStart);
      bpsB = Number(((b - snap.awayStart) * 10_000n) / snap.awayStart);
    }
    const now = this.options.now?.() ?? Date.now();
    const minute = Math.max(0, Math.floor((Math.min(now, f.matchEndMs) - f.kickoffMs) / 60_000));
    const current: Observation = { minute, scoreA: score[0], scoreB: score[1], bpsA, bpsB };
    const lastLine = [...lines].reverse().find((l) => l.facts);
    const previous = lastLine?.facts?.announced ?? lastLine?.facts?.current ?? { minute: 0, scoreA: 0, scoreB: 0, bpsA: 0, bpsB: 0 };
    const changed = previous.scoreA !== score[0] || previous.scoreB !== score[1];
    const hold = heldScore(current, previous, this.goalHolds.get(id) ?? null, now, Number(setting("COMMENTARY_GOAL_HOLD_SECONDS", "60")) * 1000);
    if (hold.pending) this.goalHolds.set(id, hold.pending); else this.goalHolds.delete(id);
    const holding = !f.settled && changed && !hold.ready;
    const opening = !["professional", "witty"].every((v) => lines.some((l) => l.kind === "kickoff" && l.voice === v));
    const fullTimeCalled = ["professional", "witty"].every((v) => lines.some((l) => l.kind === "full_time" && l.voice === v));
    const kind: Kind = f.settled ? fullTimeCalled ? "post_match" : "full_time" : opening ? "kickoff" : changed && hold.ready ? "score" : "interval";
    const closing = kind === "post_match" && voices.every((voice) => lines.some((l) => l.kind === "post_match" && l.facts?.phase !== "closing" && l.voice === voice));
    const observed = await this.db!.from("league_commentary_observations").upsert({ scope: this.options.scope, fixture_id: id, minute,
      score_a: score[0], score_b: score[1], bps_a: bpsA, bps_b: bpsB }, { onConflict: "scope,fixture_id,minute" });
    if (observed.error) throw observed.error;
    const sampleIndex = samples.findIndex((sample) => sample.minute === minute);
    if (sampleIndex < 0) samples.push(current); else samples[sampleIndex] = current;
    const bucket = Math.floor(minute / 5);
    const liveCapacity = Math.max(2, (Number(setting("COMMENTARY_MAX_LINES_PER_MATCH", "90")) || 90) - 8);
    const quietSlots = Math.max(1, Math.floor(liveCapacity / 6));
    const quietMinutes = Math.max(5, Math.ceil((f.matchEndMs - f.kickoffMs) / 60_000 / quietSlots / 5) * 5);
    const holdBucket = Math.floor(minute / 2);
    const name = this.options.name ?? this.options.symbol;
    const acceptedHistory = lines.flatMap((l) => l.facts?.announced ? [l.facts.announced] : l.facts && !l.facts.holding ? [l.facts.current] : [])
      .filter((entry, index, all) => index === 0 || JSON.stringify(entry) !== JSON.stringify(all[index - 1]));
    const basic = matchStory({ current, previous, history: history.filter((h) => h.minute <= minute), kind, holding,
      acceptedHistory,
      teamA: name(f.homeTeamId), teamB: name(f.awayTeamId), league: this.options.league, forfeit });
    const [context, articles] = await Promise.all([
      this.options.context?.(f.homeTeamId, f.awayTeamId, f.fixtureId, f.settled).catch(() => null) ?? null,
      kind === "interval" && !holding ? this.options.news?.().catch(() => []) ?? [] : [],
    ]);
    const covered = new Set(lines.flatMap((l) => l.facts?.newsUrl ? [newsIdentity({ url: l.facts.newsUrl })] : []));
    const aliases = [name(f.homeTeamId), name(f.awayTeamId), this.options.symbol(f.homeTeamId), this.options.symbol(f.awayTeamId)];
    aliases.push(...aliases.slice(0, 2).map((n) => n.replace(/\b(?:Corporation|Inc\.?|Ltd\.?|plc)\b/gi, "").replace(/[.,]/g, "").trim()));
    const relevant = relevantNews(articles, aliases, this.options.league);
    const freshNews = relevant.find((n) => !covered.has(newsIdentity(n)) && Date.parse(n.publishedAt) <= now && now - Date.parse(n.publishedAt) <= 24 * 60 * 60_000) ?? null;
    // News supplements the match. It must not take over every poll or starve live coverage.
    const lastNews = [...lines].reverse().find((l) => l.event === "news");
    const news = lastNews?.minute != null && minute - lastNews.minute < 10 ? null : freshNews;
    if (kind === "interval" && !news && (holding ? lines.some((l) => l.event === "momentum" && l.minute !== null && Math.floor(l.minute / 2) === holdBucket)
      : minute < quietMinutes || lines.some((l) => l.kind === "interval" && l.event !== "momentum" && l.minute !== null && Math.floor(l.minute / quietMinutes) === Math.floor(minute / quietMinutes)))) return;
    const editorial = editorialStory(basic, kind, context, news, [this.options.symbol(f.homeTeamId), this.options.symbol(f.awayTeamId)]);
    const story = directBooth(editorial, kind, lines, `${this.options.scope}:${id}:${kind}:${minute}:${score}`, closing);
    const eventKey = kind === "post_match" ? `post_match:${closing ? "closing" : "review"}` : kind === "full_time" || kind === "kickoff" ? kind
      : story.event === "news" ? `news:${createHash("sha256").update(story.newsUrl!).digest("hex").slice(0, 16)}` : holding ? `momentum:${holdBucket}` : `${kind}:${score[0]}-${score[1]}:${kind === "interval" ? bucket : minute}`;
    const eventPrefix = `${this.options.scope}:${id}:${eventKey}:`;
    const partial = lines.find((l) => l.id.startsWith(eventPrefix));
    const eventStory = partial?.facts ?? story;
    const beforeEvent = lines.filter((l) => !l.id.startsWith(eventPrefix));
    const turns = speakingTurns(eventStory, kind, beforeEvent);
    const cap = Math.max(10, Number(setting("COMMENTARY_MAX_LINES_PER_MATCH", "90")) || 90);
    if (kind !== "full_time" && kind !== "post_match" && lines.length + turns.filter((voice) => !lines.some((l) => l.id === `${eventPrefix}${voice}`)).length > cap - 8) return;
    // Suppress the whole optional exchange, so replies never reference a skipped bulletin.
    if (!partial && kind === "interval" && repeatedCommentary(fallbackLine(eventStory, turns[0], lines.map((l) => l.line)), lines.slice(-24).map((l) => l.line))) return;
    for (const voice of turns) {
      const eventId = `${eventPrefix}${voice}`;
      if (lines.some((l) => l.id === eventId)) continue;
      await this.publish(id, eventId, kind, voice, eventStory, lines);
    }
  }

  private async publish(id: string, eventId: string, kind: Kind, voice: Voice, story: Story, lines: LeagueCommentaryLine[]) {
    const cap = Math.max(10, Number(setting("COMMENTARY_MAX_LINES_PER_MATCH", "90")) || 90);
    // Eight mandatory closing turns also run after a cap reduction or a legacy full feed.
    if (kind !== "full_time" && kind !== "post_match" && lines.length >= cap - 8) return;
    const recent = lines.slice(-24).map((l) => l.line);
    let text = fallbackLine(story, voice, recent, lines.filter((l) => l.voice === voice).length);
    let tokensUsed = 0, source = "template", rejection: string | null = null;
    const previousLine = lines.at(-1);
    const replyTo = previousLine?.id.startsWith(eventId.slice(0, eventId.lastIndexOf(":") + 1)) ? previousLine : null;
    const prefix = voice === "professional" ? "PRO" : voice === "witty" ? "WITTY" : "ORACLE";
    const key = setting(`COMMENTARY_LLM_${prefix}_API_KEY`) || setting("COMMENTARY_LLM_API_KEY");
    const model = setting(`COMMENTARY_LLM_${prefix}_MODEL`, voice === "witty" ? "openai/gpt-oss-20b" : "openai/gpt-oss-120b");
    const completion = commentaryCompletion(model, setting(`COMMENTARY_LLM_${prefix}_MAX_COMPLETION_TOKENS`));
    const reserve = Math.max(completion.max_completion_tokens, Number(setting("COMMENTARY_TOKEN_RESERVE", "1000")) || 1000);
    const matchBudget = Number(setting("COMMENTARY_MATCH_TOKEN_BUDGET", "5000"));
    // Reserve model capacity for the closing exchange instead of spending it all early.
    const closingReserve = kind === "full_time" || kind === "post_match" ? 0 : Math.min(8 * reserve, Math.floor(matchBudget / 2));
    if (setting("COMMENTARY_ENABLED") === "true" && key && Date.now() >= (this.backoff.get(voice) ?? 0)
      && this.dailyTokens + reserve <= Number(setting("COMMENTARY_DAILY_TOKEN_BUDGET", "30000"))
      && lines.reduce((n, l) => n + l.tokensUsed, 0) + reserve + closingReserve <= matchBudget) {
      try {
        const response = await fetch(`${setting("COMMENTARY_LLM_BASE_URL", "https://api.groq.com/openai/v1")}/chat/completions`, {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(12_000),
          body: JSON.stringify({ model, ...completion, temperature: voice === "witty" ? 1 : voice === "analytics" ? 0.5 : 0.8, messages: [
            { role: "system", content: boothPrompt(voice, story) },
            { role: "user", content: JSON.stringify({ event: story.event, phase: story.phase, topic: story.topic, emotion: story.emotion,
              allowedFacts: Object.fromEntries(factChoices(story, voice, recent).map((key) => [key, story.statements[key]])),
              role: voice === "professional" ? "host" : voice === "witty" ? "react to the previous speaker" : "evidence and interpretation",
              previousLines: lines.slice(-6).map((l) => ({ speaker: names[l.voice], text: l.line })),
              replyTo: replyTo ? { speaker: names[replyTo.voice], text: replyTo.line } : null }) },
          ] }),
        });
        if (!response.ok) {
          rejection = `http-${response.status}`;
          this.backoff.set(voice, Date.now() + (response.status === 429 ? 120_000 : 60_000));
        } else {
          const body = await response.json() as { choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { total_tokens?: number } };
          tokensUsed = body.usage?.total_tokens ?? reserve;
          const validated = validateLeagueOutput(body.choices?.[0]?.message?.content?.trim() ?? "", story, voice, recent);
          rejection = body.choices?.[0]?.finish_reason === "length" ? "truncated" : validated.reason;
          if (validated.line && !rejection) { text = validated.line; source = "model"; }
        }
      } catch (error) {
        rejection = "request-failed"; this.backoff.set(voice, Date.now() + 60_000);
        logger.warn("[LeagueCommentary] template fallback", { error: String(error) });
      }
    }
    this.dailyTokens += tokensUsed;
    if (rejection) logger.info("[LeagueCommentary] rejected output", { id, voice, reason: rejection });
    const { data, error } = await this.db!.from("league_commentary_lines").insert({ scope: this.options.scope, fixture_id: id, event_id: eventId,
      voice, kind, line: text, tokens_used: tokensUsed, minute: story.current.minute, event: story.event, facts: story,
      generation_source: source, rejection_reason: rejection }).select("created_at").single();
    if (error) { if (error.code !== "23505") throw error; this.linesCache.delete(id); return; }
    lines.push({ id: eventId, voice, kind, line: text, tokensUsed, createdAt: data.created_at, minute: story.current.minute, event: story.event, facts: story });
    this.linesCache.set(id, { at: Date.now(), lines });
    if (kind === "post_match" && story.phase === "closing" && voice === "professional") {
      this.completed.add(id);
      this.observations.delete(id);
    }
  }
}

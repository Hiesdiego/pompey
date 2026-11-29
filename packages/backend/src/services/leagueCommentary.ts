import type { SupabaseClient } from "@supabase/supabase-js";
import type { Address, PublicClient } from "viem";
import { scoreFromSnapshot, stockScoreFromSnapshot } from "@tickr/shared/matchScore";
import { logger } from "../lib/logger.js";
import { commentaryCompletion, prepareCommentary } from "./cupCommentaryGeneration.js";
import { drawCommentary, transferCommentary, type CommentaryFixture, type CommentarySlot } from "./leagueCommentarySelection.js";

type Voice = "professional" | "witty" | "analytics";
type Kind = "kickoff" | "score" | "interval" | "full_time";
export interface LeagueCommentaryLine {
  id: string; voice: Voice; kind: Kind; line: string; tokensUsed: number; createdAt: string;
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
  price: (id: number) => bigint;
  result?: (id: bigint) => Promise<[number, number] | null>;
}
const snapshotAbi = [{ type: "function", name: "getSnapshot", stateMutability: "view", inputs: [{ name: "seasonId", type: "uint256" }, { name: "fixtureId", type: "uint256" }], outputs: [{ type: "tuple", components: [
  { name: "homeStart", type: "uint256" }, { name: "awayStart", type: "uint256" }, { name: "homeEnd", type: "uint256" }, { name: "awayEnd", type: "uint256" }, { name: "startSubmitted", type: "bool" }, { name: "endSubmitted", type: "bool" },
] }] }] as const;
const voices: Voice[] = ["professional", "witty", "analytics"];
const names = { professional: "Dee", witty: "Rekt", analytics: "Ora" };
const banned = /\b(manipulat(?:ion|ed|e)|rigged|insider|guaranteed|kalshi|polymarket)\b/i;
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

  constructor(private readonly db: SupabaseClient | null, private readonly options: Options) {}

  async start() {
    if (!this.db) return;
    for (const table of ["league_commentary_rounds", "league_commentary_lines"]) {
      const { error } = await this.db.from(table).select("scope").limit(1);
      if (error) { logger.error("[LeagueCommentary] run backend/sql/league-commentary.sql", { error: error.message }); return; }
    }
    this.ready = true;
    this.timer = setInterval(() => void this.tick(), 30_000);
    void this.tick();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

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
    if (cached && Date.now() - cached.at < 5_000) return cached.lines;
    const { data, error } = await this.db.from("league_commentary_lines").select("event_id,voice,kind,line,tokens_used,created_at")
      .eq("scope", this.options.scope).eq("fixture_id", id).order("created_at", { ascending: true });
    if (error) throw error;
    const lines = (data ?? []).map((r) => ({ id: r.event_id, voice: r.voice as Voice, kind: r.kind as Kind, line: r.line, tokensUsed: r.tokens_used, createdAt: r.created_at }));
    this.linesCache.set(id, { at: Date.now(), lines });
    return lines;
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
    if (voices.every((v) => lines.some((l) => l.kind === "full_time" && l.voice === v))) return;
    const snap = await this.options.client.readContract({ address: this.options.oracle, abi: snapshotAbi, functionName: "getSnapshot", args: [this.options.seasonId, f.fixtureId] });
    let score: [number, number];
    if (f.settled && this.options.result) {
      const result = await this.options.result(f.fixtureId);
      if (!result) return;
      score = result;
    } else {
      if (!snap.startSubmitted || snap.homeStart <= 0n || snap.awayStart <= 0n) return;
      if (f.settled && !snap.endSubmitted) return;
      // Once the window ends, only confirmed end snapshots may be described.
      if (!snap.endSubmitted && Date.now() >= f.matchEndMs) return;
      const a = snap.endSubmitted ? snap.homeEnd : this.options.price(f.homeTeamId);
      const b = snap.endSubmitted ? snap.awayEnd : this.options.price(f.awayTeamId);
      if (a <= 0n || b <= 0n) return;
      score = (this.options.league === "stocks" ? stockScoreFromSnapshot : scoreFromSnapshot)(snap.homeStart, snap.awayStart, a, b);
    }
    const minute = Math.max(0, Math.floor((Math.min(Date.now(), f.matchEndMs) - f.kickoffMs) / 60_000));
    const facts = { teamA: this.options.symbol(f.homeTeamId), teamB: this.options.symbol(f.awayTeamId), scoreA: score[0], scoreB: score[1], minute };
    const lastScore = lines.at(-1);
    const scoreKey = `${score[0]}-${score[1]}`;
    const kind: Kind = f.settled ? "full_time" : !voices.every((v) => lines.some((l) => l.kind === "kickoff" && l.voice === v)) ? "kickoff" : lastScore && !lastScore.id.includes(`:${lastScore.kind}:${scoreKey}:`) ? "score" : "interval";
    // Ten-minute booth exchanges; score events are limited to one per minute.
    const bucket = kind === "interval" ? Math.floor(minute / 10) : minute;
    if (kind === "interval" && bucket === 0) return;
    const eventKey = kind === "full_time" ? kind : `${kind}:${scoreKey}:${kind === "kickoff" ? 0 : bucket}`;
    for (const voice of voices) {
      const eventId = `${this.options.scope}:${id}:${eventKey}:${voice}`;
      if (lines.some((l) => l.id === eventId)) continue;
      const board = `${facts.teamA} ${score[0]}-${score[1]} ${facts.teamB}`;
      const at = f.settled ? "Full-time" : `${minute}'`;
      const template = voice === "professional" ? `${at}: ${board}. ${f.settled ? "The result is confirmed." : "Rekt, Ora, the booth is yours."}`
        : voice === "witty" ? `${at}: ${board}. ${f.settled ? "The scoreboard gets the last word, Dee." : "Dee, even the charts want a seat in the dugout."}`
        : `${at}: ${board}. ${score[0] === score[1] ? "Level on goals." : `The goal margin is ${Math.abs(score[0] - score[1])}.`}`;
      await this.publish(id, eventId, kind, voice, facts, template, lines);
    }
  }

  private async publish(id: string, eventId: string, kind: Kind, voice: Voice, facts: Record<string, string | number>, template: string, lines: LeagueCommentaryLine[]) {
    const cap = Number(setting("COMMENTARY_MAX_LINES_PER_MATCH", "90"));
    // Keep three closing slots available even in a busy match.
    if (lines.length >= cap - (kind === "full_time" ? 0 : 3)) return;
    let text = template, tokensUsed = 0;
    const prefix = voice === "professional" ? "PRO" : voice === "witty" ? "WITTY" : "ORACLE";
    const key = setting(`COMMENTARY_LLM_${prefix}_API_KEY`);
    const model = setting(`COMMENTARY_LLM_${prefix}_MODEL`, voice === "witty" ? "openai/gpt-oss-20b" : "openai/gpt-oss-120b");
    const completion = commentaryCompletion(model, setting(`COMMENTARY_LLM_${prefix}_MAX_COMPLETION_TOKENS`));
    const reserve = Number(setting("COMMENTARY_TOKEN_RESERVE", "1000"));
    if (setting("COMMENTARY_ENABLED") === "true" && key && Date.now() >= (this.backoff.get(voice) ?? 0)
      && this.dailyTokens + reserve <= Number(setting("COMMENTARY_DAILY_TOKEN_BUDGET", "30000"))
      && lines.reduce((n, l) => n + l.tokensUsed, 0) + reserve <= Number(setting("COMMENTARY_MATCH_TOKEN_BUDGET", "5000"))) {
      try {
        const response = await fetch(`${setting("COMMENTARY_LLM_BASE_URL", "https://api.groq.com/openai/v1")}/chat/completions`, {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(12_000),
          body: JSON.stringify({ model, ...completion, temperature: voice === "witty" ? 1 : 0.5, messages: [
            { role: "system", content: `You are ${names[voice]} in TICKR's ${this.options.league} league football commentary booth with Dee, Rekt and Ora. ${voice === "professional" ? "Lead with lively, precise match calls." : voice === "witty" ? "Give dry, playful football humour about this performance; roast the performance, never the audience." : "Give calm numerical analysis; use supplied figures exactly, never calculate new ones."} Write at most 160 characters. Only supplied facts are true. Scores before full-time are provisional. Never invent news, prices or winners, give financial advice, or mention AI.` },
            { role: "user", content: JSON.stringify({ event: kind, facts, previousLines: lines.slice(-6).map((l) => ({ voice: l.voice, text: l.line })) }) },
          ] }),
        });
        if (!response.ok) { this.backoff.set(voice, Date.now() + (response.status === 429 ? 120_000 : 60_000)); }
        else {
          const body = await response.json() as { choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { total_tokens?: number } };
          tokensUsed = body.usage?.total_tokens ?? reserve;
          const candidate = prepareCommentary(body.choices?.[0]?.message?.content?.trim() ?? "", facts, kind === "full_time" ? "review" : "live");
          const numbers = new Set(Object.values(facts).flatMap((v) => String(v).match(/\d+(?:\.\d+)?/g) ?? []));
          if (candidate && candidate.length <= 280 && body.choices?.[0]?.finish_reason !== "length" && !banned.test(candidate)
            && !(candidate.match(/\d+(?:\.\d+)?/g) ?? []).some((n) => !numbers.has(n))
            && !lines.slice(-6).some((l) => l.line === candidate)) text = candidate;
        }
      } catch (error) { this.backoff.set(voice, Date.now() + 60_000); logger.warn("[LeagueCommentary] template fallback", { error: String(error) }); }
    }
    this.dailyTokens += tokensUsed;
    const { data, error } = await this.db!.from("league_commentary_lines").insert({ scope: this.options.scope, fixture_id: id, event_id: eventId, voice, kind, line: text, tokens_used: tokensUsed }).select("created_at").single();
    if (error) { if (error.code !== "23505") throw error; this.linesCache.delete(id); return; }
    lines.push({ id: eventId, voice, kind, line: text, tokensUsed, createdAt: data.created_at });
  }
}

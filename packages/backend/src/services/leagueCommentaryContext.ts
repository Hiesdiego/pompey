export interface NewsItem { title: string; url: string; publishedAt: string; source: string }
export interface LeagueContext { statements: Record<string, string>; sources?: { label: string; url: string; publishedAt?: string }[]; fetchedAt: string }
export interface Standing { teamId: number; played: number; won: number; drawn: number; lost: number; points: number }
export interface PastMatch { opponentTeamId: number; result: "W" | "D" | "L"; goalsFor: number; goalsAgainst: number }

export function leagueStatements(rows: Standing[], home: number, away: number, name: (id: number) => string, form: { home: PastMatch[]; away: PastMatch[] } | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [side, id, past] of [["A", home, form?.home], ["B", away, form?.away]] as const) {
    const row = rows.find((r) => r.teamId === id);
    // Points and records are authoritative even while goal tiebreak indexing catches up.
    if (row) out[`standing${side}`] = `${name(id)} have ${row.points} league points from ${row.played} matches: ${row.won} wins, ${row.drawn} draws and ${row.lost} losses.`;
    if (past?.length) {
      out[`form${side}`] = `${name(id)}'s last ${past.length} settled matches: ${past.map((m) => m.result).join(", ")} (latest first).`;
      const last = past[0];
      out[`past${side}`] = `${name(id)}'s previous settled match was ${last.goalsFor}-${last.goalsAgainst} against ${name(last.opponentTeamId)}.`;
      const run = past.findIndex((match) => match.result !== last.result);
      const count = run < 0 ? past.length : run;
      if (count >= 2) out[`streak${side}`] = `${name(id)} come in off ${count} consecutive ${last.result === "W" ? "wins" : last.result === "L" ? "defeats" : "draws"} in their recent settled matches.`;
      else if (past.length >= 3 && past.every((m) => m.result !== "L")) out[`streak${side}`] = `${name(id)} are unbeaten across their last ${past.length} settled matches.`;
    }
  }
  const a = rows.find((r) => r.teamId === home), b = rows.find((r) => r.teamId === away);
  if (a && b) out.gap = a.points === b.points ? `${name(home)} and ${name(away)} are level on ${a.points} league points in the latest table.`
    : `${name(a.points > b.points ? home : away)} hold a ${Math.abs(a.points - b.points)}-point advantage over ${name(a.points > b.points ? away : home)} in the latest table.`;
  const meeting = form?.home.find((m) => m.opponentTeamId === away);
  if (meeting) out.headToHead = `Their most recent meeting in ${name(home)}'s available recent form finished ${name(home)} ${meeting.goalsFor}-${meeting.goalsAgainst} ${name(away)}.`;
  return out;
}

export function leagueContextProvider(options: {
  standings: () => Promise<Standing[]>;
  form: (home: number, away: number, fixtureId: bigint) => Promise<{ home: PastMatch[]; away: PastMatch[] } | null>;
  name: (id: number) => string;
  league: "stocks" | "crypto";
}) {
  const cache = new Map<string, { at: number; value: LeagueContext }>();
  return async (home: number, away: number, fixtureId: bigint, refresh = false): Promise<LeagueContext> => {
    const key = `${home}:${away}:${fixtureId}`, now = Date.now();
    const cached = cache.get(key);
    if (!refresh && cached && now - cached.at < 60_000) return cached.value;
    const [table, form] = await Promise.allSettled([options.standings(), options.form(home, away, fixtureId)]);
    const campaign = options.league === "stocks" ? baseStocksContext(now) : null;
    const value: LeagueContext = { fetchedAt: new Date(now).toISOString(), sources: campaign?.sources,
      statements: { ...leagueStatements(table.status === "fulfilled" ? table.value : [], home, away, options.name, form.status === "fulfilled" ? form.value : null), ...campaign?.statements } };
    cache.set(key, { at: now, value });
    return value;
  };
}

const https = (value: string) => { try { return new URL(value).protocol === "https:"; } catch { return false; } };
const clean = (value: string) => value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, "")
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/** Read only dated headlines and links; article bodies never become model instructions. */
export function parseNews(body: string, now: number): NewsItem[] {
  let candidates: unknown[];
  try { const json: unknown = JSON.parse(body); candidates = Array.isArray(json) ? json : []; }
  catch {
    const field = (xml: string, tag: string) => clean(xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] ?? "");
    candidates = (body.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? []).slice(0, 100).map((item) => ({
      title: field(item, "title"), url: field(item, "link") || clean(item.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i)?.[1] ?? ""),
      publishedAt: field(item, "pubDate") || field(item, "published") || field(item, "updated"),
    }));
  }
  return candidates.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.title !== "string" || typeof row.url !== "string" || typeof row.publishedAt !== "string" || !https(row.url)) return [];
    const date = Date.parse(row.publishedAt), title = clean(row.title);
    if (!Number.isFinite(date) || date > now || date < now - 24 * 60 * 60_000 || title.length < 12 || title.length > 200) return [];
    // Reject obvious injected instructions even though titles remain source quotations.
    if (/ignore (?:all|previous)|system prompt|api.key|you are (?:an?|the)|<script|follow these instructions|\b(?:Dee|Rekt|Ora)\s*:/i.test(title)) return [];
    return [{ title, url: row.url, publishedAt: new Date(date).toISOString(), source: new URL(row.url).hostname.replace(/^www\./, "") }];
  }).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

/** Separate desk defaults keep a stock broadcast from researching only crypto headlines. */
export function newsFeeds(league: "stocks" | "crypto"): string[] {
  const configured = process.env[`LEAGUE_COMMENTARY_${league.toUpperCase()}_NEWS_URLS`] || process.env.LEAGUE_COMMENTARY_NEWS_URL || process.env.COMMENTARY_NEWS_URL;
  return configured ? configured.split(",").map((url) => url.trim()).filter(https).slice(0, 4)
    : league === "stocks" ? ["https://www.cnbc.com/id/100003114/device/rss/rss.html", "https://www.cnbc.com/id/19854910/device/rss/rss.html"]
    : ["https://www.coindesk.com/arc/outboundfeeds/rss/"];
}

export function newsIdentity(item: Pick<NewsItem, "url">): string {
  const url = new URL(item.url);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (/^utm_|^(?:ref|source|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  return url.toString().replace(/\/$/, "");
}

export function relevantNews(items: NewsItem[], aliases: string[], market?: "stocks" | "crypto") {
  const direct = (item: NewsItem) => aliases.some((alias) => {
    if (alias.length < 3) return false;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Short symbols must be uppercase, to avoid e.g. English "near" matching NEAR.
    return new RegExp(`\\b${escaped}\\b`, alias.length <= 4 && alias === alias.toUpperCase() ? "" : "i").test(item.title);
  });
  // Market-wide policy and economic releases can be relevant without naming either team.
  // They remain attributed backdrop; the booth never treats them as proven price causes.
  const macro = /\b(?:Federal Reserve|FOMC|interest rates?|inflation|consumer prices|jobs report|nonfarm payrolls|tariffs)\b/i;
  return [...items.filter(direct), ...items.filter((item) => !direct(item) && market && macro.test(item.title))];
}

/** One shared, short-lived cache for all league matches, including failures. */
export class LeagueNews {
  private at = 0;
  private items: NewsItem[] = [];
  private pending: Promise<NewsItem[]> | null = null;
  constructor(private readonly urls: string | string[] = newsFeeds("crypto")) {}
  async get(now = Date.now()): Promise<NewsItem[]> {
    if (this.pending) return this.pending;
    if (now - this.at < 120_000) return this.items.filter((i) => now - Date.parse(i.publishedAt) <= 24 * 60 * 60_000);
    this.pending = (async () => {
      const reads = await Promise.allSettled((Array.isArray(this.urls) ? this.urls : [this.urls]).filter(https).slice(0, 4).map(async (url) => {
        const response = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { Accept: "application/rss+xml, application/atom+xml, application/json, application/xml" } });
        if (!response.ok) return [];
        const text = await response.text();
        return text.length <= 1_000_000 ? parseNews(text, now) : [];
      }));
      const seen = new Set<string>();
      return reads.flatMap((read) => read.status === "fulfilled" ? read.value : [])
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).filter((item) => {
          const key = newsIdentity(item);
          if (seen.has(key)) return false;
          seen.add(key); return true;
        });
    })().then((items) => { this.at = now; this.items = items; return items; }).finally(() => { this.pending = null; });
    return this.pending;
  }
}

/** Verified Base campaign context, automatically expires after its published end. */
export function baseStocksContext(now: number): LeagueContext | null {
  if (now < Date.parse("2026-11-05T00:00:00Z") || now >= Date.parse("2026-12-13T00:00:00Z")) return null;
  return { fetchedAt: "2026-11-30T00:00:00Z", statements: { campaign: "Base's Stocks Maxxing season runs through December 12. Tokenized stocks are part of that builder conversation." },
    sources: [{ label: "Base: Stocks Maxxing", url: "https://www.base.org/stocksmaxxing" }] };
}

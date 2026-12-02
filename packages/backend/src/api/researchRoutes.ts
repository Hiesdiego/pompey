import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { TICKR_TEAMS } from "@tickr/shared/teams";
import { STOCK_TEAMS } from "../services/stockTeams.js";
import { LeagueNews, newsFeeds, relevantNews } from "../services/leagueCommentaryContext.js";

/** Reuses the commentary news cache rather than polling a provider per match. */
export function buildResearchRouter() {
  const router = Router();
  router.use("/api/research", rateLimit({ windowMs: 60_000, limit: 60 }));
  const feeds = { crypto: new LeagueNews(newsFeeds("crypto")), stocks: new LeagueNews(newsFeeds("stocks")) };
  const cache = new Map<string, { at: number; value: unknown }>();
  router.get("/api/research/:league/:symbol", async (req, res) => {
    const league = String(req.params.league);
    const symbol = String(req.params.symbol).toUpperCase();
    if ((league !== "stocks" && league !== "crypto") || !/^[A-Z0-9.-]{1,12}$/.test(symbol)) { res.status(400).json({ error: "Invalid research asset" }); return; }
    const key = `${league}:${symbol}`, now = Date.now();
    res.setHeader("Cache-Control", "public, max-age=120");
    const cached = cache.get(key);
    if (cached && now - cached.at < 300_000) { res.json(cached.value); return; }
    const stock = league === "stocks";
    const team = stock ? STOCK_TEAMS.find((t) => t.ticker === symbol || t.tokenSymbol.toUpperCase() === symbol) : TICKR_TEAMS.find((t) => t.symbol === symbol);
    const ticker = team && "ticker" in team ? team.ticker : symbol;
    const aliases = [ticker, ...(team ? [team.name, team.name.split(" ")[0]] : [])];
    const news = relevantNews(await feeds[league].get(now), aliases, league).slice(0, 6);
    let earnings: { date: string; hour: string; sourceUrl: string } | null = null;
    let earningsStatus = stock ? "unavailable" : "not-applicable";
    if (stock && process.env.FINNHUB_API_KEY) {
      try {
        const from = new Date(now - 7 * 86_400_000).toISOString().slice(0, 10);
        const to = new Date(now + 90 * 86_400_000).toISOString().slice(0, 10);
        const url = new URL("https://finnhub.io/api/v1/calendar/earnings");
        url.search = new URLSearchParams({ from, to, symbol: ticker }).toString();
        const response = await fetch(url, { headers: { "X-Finnhub-Token": process.env.FINNHUB_API_KEY }, signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error("Calendar unavailable");
        const data = await response.json() as { earningsCalendar?: Array<{ symbol: string; date: string; hour: string }> };
        const row = data.earningsCalendar?.filter((e) => e.symbol === ticker && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && Date.parse(`${e.date}T23:59:59Z`) >= now).sort((a, b) => a.date.localeCompare(b.date))[0];
        earnings = row ? { date: row.date, hour: row.hour, sourceUrl: `https://finnhub.io/stock/${encodeURIComponent(ticker)}` } : null;
        earningsStatus = row ? "available" : "not-scheduled";
      } catch { /* Calendar failure does not hide news or other research. */ }
    }
    const value = { symbol: ticker, news, earnings, earningsStatus, asOf: new Date(now).toISOString() };
    cache.set(key, { at: now, value });
    if (cache.size > 250) cache.delete(cache.keys().next().value!);
    res.json(value);
  });
  return router;
}

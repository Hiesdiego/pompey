import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LeagueCommentaryPanel } from "./LeagueCommentaryPanel";

test("feed renders match minutes, highlighted events, controls and legacy entries", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  client.setQueryData(["league-commentary", "stocks", "1"], { selected: true, lines: [
    { id: "new", voice: "professional", kind: "score", event: "equalizer", minute: 16, line: "NVDA 2-2 AAPL. Back level.", createdAt: "2026-11-30T12:16:00Z" },
    { id: "legacy", voice: "analytics", kind: "interval", line: "A legacy observation.", createdAt: "2026-11-30T12:17:00Z" },
  ] });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(LeagueCommentaryPanel, {
    league: "stocks", fixtureId: "1", selected: true, settled: false,
  })));
  assert.match(html, /Equalizer/);
  assert.match(html, /16&#x27;/);
  assert.match(html, /Key moments/);
  assert.match(html, /All commentary/);
  assert.match(html, /Following latest/);
  assert.match(html, /aria-live="off"/);
  assert.match(html, /Archive/);
  assert.match(html, /A legacy observation/);
  assert.match(html, /border-blue-500\/20/);
  client.clear();
});

test("voided and unselected fixtures have no commentary panel", () => {
  for (const options of [{ selected: false, voided: false }, { selected: true, voided: true }]) {
    const client = new QueryClient();
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(LeagueCommentaryPanel, {
      league: "stocks", fixtureId: "1", settled: false, ...options,
    })));
    assert.equal(html, ""); client.clear();
  }
});

test("post-match analysis and attributed news remain visible in the archive", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  client.setQueryData(["league-commentary", "crypto", "2"], { selected: true, lines: [
    { id: "news", voice: "analytics", kind: "interval", event: "news", minute: 20, line: "Solana developers published an update.", createdAt: "2026-11-30T12:20:00Z", sources: [{ label: "Publisher", url: "https://example.com/solana", publishedAt: "2026-11-30T12:00:00Z" }] },
    { id: "review", voice: "professional", kind: "post_match", event: "analysis", minute: 60, line: "The confirmed margin was narrow.", createdAt: "2026-11-30T13:00:00Z" },
  ] });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(LeagueCommentaryPanel, { league: "crypto", fixtureId: "2", selected: true, settled: true })));
  assert.match(html, /Post-match analysis/);
  assert.match(html, /https:\/\/example.com\/solana/);
  assert.match(html, /Publisher/);
  assert.match(html, /UTC/);
  assert.match(html, /News &amp; numbers/);
  client.clear();
});

test("completed broadcasts show the host farewell, closing chapter and conversational replies", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  client.setQueryData(["league-commentary", "crypto", "3"], { selected: true, lines: [
    { id: "closing:ora", voice: "analytics", kind: "post_match", phase: "closing", line: "Solana earn 3 league points.", minute: 60, createdAt: "2026-11-30T13:00:00Z" },
    { id: "closing:dee", voice: "professional", kind: "post_match", phase: "closing", replyTo: "Rekt", broadcastComplete: true, line: "Thanks for following the match on Tickr. See you next round.", minute: 60, createdAt: "2026-11-30T13:00:01Z" },
  ] });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(LeagueCommentaryPanel, { league: "crypto", fixtureId: "3", selected: true, settled: true })));
  assert.match(html, /Broadcast complete/);
  assert.match(html, /The league picture &amp; final word/);
  assert.match(html, /Replying to Rekt/);
  assert.match(html, />Post-match</);
  client.clear();
});

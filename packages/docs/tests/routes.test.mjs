import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { docs, getDoc, groups, searchDocs } from "../src/lib/content.ts";
import { campaignSnapshot } from "../src/lib/content-maxxing.ts";
test("every guide has a unique routable slug, including nested stock and arena guides", () => {
  const seen = new Set();
  for (const doc of docs) {
    assert.ok(!seen.has(doc.slug)); seen.add(doc.slug);
    assert.ok(doc.slug.split("/").every((part) => /^[a-z0-9-]+$/.test(part)));
    assert.equal(getDoc(doc.slug.split("/").join("/")), doc);
  }
  for (const path of ["stock-league/scoring","stock-league/how-to-play","stock-meme-arena/overview","stock-meme-arena/faq"]) assert.ok(getDoc(path), path);
  for (const path of ["stocks-maxxing", "contracts", "scoring", "price-sources-settlement", "how-to-verify", "markets-and-arena", "metrics", "architecture", "tick-and-roadmap"]) assert.ok(getDoc(path), path);
});
test("public guides have valid section anchors, tables, explorer addresses and resource destinations", () => {
  for (const doc of docs) {
    assert.ok(groups.includes(doc.group), doc.slug);
    const anchors = new Set();
    for (const section of doc.sections) {
      assert.ok(!anchors.has(section.id), `${doc.slug}#${section.id}`);
      anchors.add(section.id);
      if (section.table) for (const row of section.table.rows) assert.equal(row.length, section.table.headers.length, doc.slug);
      for (const link of section.links ?? []) assert.match(link.address, /^0x[0-9a-fA-F]{40}$/);
      for (const resource of section.resources ?? []) {
        if (resource.href.startsWith("https://")) { assert.equal(new URL(resource.href).protocol, "https:"); continue; }
        assert.ok(resource.href.startsWith("/") && !resource.href.startsWith("//"), resource.href);
        const [slug, anchor] = resource.href.slice(1).split("#");
        const target = getDoc(slug);
        assert.ok(target, `Broken resource: ${resource.href}`);
        if (anchor) assert.ok(target.sections.some(item => item.id === anchor), resource.href);
      }
    }
  }
  assert.equal(getDoc("public-stats"), undefined, "The internal spec must not become a public page");
});
test("search finds information in the new tables, steps and contract directory", () => {
  assert.ok(searchDocs("6,500").some(doc => doc.slug === "metrics"));
  assert.ok(searchDocs("getSnapshot seasonId").some(doc => doc.slug === "how-to-verify"));
  assert.ok(searchDocs("0xd36fc87d56fb838e7c48cc22a761f7ec76401a49").some(doc => doc.slug === "contracts"));
  assert.deepEqual(searchDocs("no-such-document-1928"), []);
});
test("campaign receipts reconcile and keep automation and time scope explicit", () => {
  assert.equal(campaignSnapshot.markets.created, campaignSnapshot.markets.resolved + campaignSnapshot.markets.open);
  assert.equal(campaignSnapshot.tick.combined, campaignSnapshot.tick.picks + campaignSnapshot.tick.openMarketSeed);
  assert.equal(new Date(campaignSnapshot.asOf).toISOString(), "2026-12-11T17:30:00.000Z");
  for (const slug of ["stocks-maxxing", "metrics"]) {
    const text = JSON.stringify(getDoc(slug));
    assert.match(text, /including automated house accounts/);
    assert.match(text, /December 10/);
    assert.match(text, /supplied/i);
  }
});
test("the production build contains every documentation URL", (t) => {
  const path = new URL("../.next/prerender-manifest.json", import.meta.url);
  if (!existsSync(path)) { t.skip("Build the docs app first to verify generated routes."); return; }
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  for (const doc of docs) assert.ok(manifest.routes[`/${doc.slug}`], `Missing built route: /${doc.slug}`);
});

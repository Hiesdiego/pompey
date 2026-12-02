import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { docs, getDoc } from "../src/lib/content.ts";
test("every guide has a unique routable slug, including nested stock and arena guides", () => {
  const seen = new Set();
  for (const doc of docs) {
    assert.ok(!seen.has(doc.slug)); seen.add(doc.slug);
    assert.ok(doc.slug.split("/").every((part) => /^[a-z0-9-]+$/.test(part)));
    assert.equal(getDoc(doc.slug.split("/").join("/")), doc);
  }
  for (const path of ["stock-league/scoring","stock-league/how-to-play","stock-meme-arena/overview","stock-meme-arena/faq"]) assert.ok(getDoc(path), path);
});
test("the production build contains every documentation URL", (t) => {
  const path = new URL("../.next/prerender-manifest.json", import.meta.url);
  if (!existsSync(path)) { t.skip("Build the docs app first to verify generated routes."); return; }
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  for (const doc of docs) assert.ok(manifest.routes[`/${doc.slug}`], `Missing built route: /${doc.slug}`);
});

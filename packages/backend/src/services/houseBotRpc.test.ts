import assert from "node:assert/strict";
import { test } from "node:test";
import { houseBotRpcUrls } from "./houseBotRpc.js";
test("public RPC failover remains available when multiple private endpoints are configured", () => {
  const urls = houseBotRpcUrls("https://private.invalid/primary", ["https://private.invalid/fallback", "https://private.invalid/extra"]);
  assert.equal(urls.length, 4);
  assert.equal(urls[0], "https://private.invalid/primary");
  assert.ok(urls.includes("https://base-sepolia-rpc.publicnode.com"));
  assert.ok(urls.includes("https://sepolia.base.org"));
  assert.equal(new Set(urls).size, urls.length);
});

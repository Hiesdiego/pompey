import assert from "node:assert/strict";
import test from "node:test";
import { HouseBotSessions, BotSessionRateLimit, sessionRetryDelay, type BotSessionState, type BotSessionDriver } from "./houseBotSessions.js";
const bot = { walletId: "wallet", privyUserId: "user", address: `0x${"11".repeat(20)}` as const,
  username: "test_bot", favouriteTeamId: 1, bio: "Automated test participant" };
const origin = "https://example.com";
const time = Date.parse("2026-12-07T12:00:00Z");
const claims = () => ({ app_id: "app", user_id: "user", session_id: "session", expiration: time / 1000 + 3600 });
const empty = (): BotSessionState => ({ sessions: {}, retryAfter: {} });
test("login cooldown respects long Retry-After values, dates and missing headers", () => {
  assert.equal(sessionRetryDelay("600", time), 600_000);
  assert.equal(sessionRetryDelay(new Date(time + 900_000).toUTCString(), time), 900_000);
  assert.equal(sessionRetryDelay(null, time), 300_000);
});

test("login is persisted encrypted, reused, and verified again after restart", async () => {
  const state = empty();
  let logins = 0, verifies = 0, writes = 0;
  const driver: BotSessionDriver = { login: async () => { logins++; return { token: "secret-jwt", claims: claims() }; },
    verify: async token => { assert.equal(token, "secret-jwt"); verifies++; return claims(); } };
  const first = new HouseBotSessions("app", origin, driver, () => time, "encryption-key");
  const save = async () => { writes++; assert.ok(!JSON.stringify(state).includes("secret-jwt")); };
  assert.equal(await first.ensure(bot, state, save), true);
  assert.equal(await first.ensure(bot, state, save), true);
  const restarted = new HouseBotSessions("app", origin, driver, () => time, "encryption-key");
  assert.equal(await restarted.ensure(bot, state, save), true);
  assert.deepEqual({ logins, verifies, writes }, { logins: 1, verifies: 1, writes: 1 });
});

test("mismatched app, user and missing session claims cannot authorize a task", async () => {
  for (const invalid of [{ ...claims(), app_id: "other" }, { ...claims(), user_id: "other" }, { ...claims(), session_id: "" }, { ...claims(), expiration: time / 1000 }]) {
    const state = empty();
    const gate = new HouseBotSessions("app", origin, { verify: async () => invalid, login: async () => ({ token: "token", claims: invalid }) }, () => time, "key");
    assert.equal(await gate.ensure(bot, state, async () => {}), false);
    assert.equal(Object.keys(state.sessions).length, 0);
  }
});

test("expiry triggers login and a durable write failure cannot authorize execution", async () => {
  let now = time, calls = 0;
  const driver = { login: async () => { calls++; return { token: "token", claims: { ...claims(), expiration: now / 1000 + 3600 } }; }, verify: async () => claims() };
  const gate = new HouseBotSessions("app", origin, driver, () => now, "key");
  const state = empty();
  await assert.rejects(gate.ensure(bot, state, async () => { throw new Error("storage unavailable"); }), /storage unavailable/);
  now += 3600_000;
  assert.equal(await gate.ensure(bot, state, async () => {}), true);
  assert.equal(calls, 2);
});

test("rate limiting is shared across bots, persisted and respected after restart", async () => {
  const state = empty();
  let calls = 0, writes = 0;
  const driver = { login: async () => { calls++; throw new BotSessionRateLimit(600_000); }, verify: async () => claims() };
  const gate = new HouseBotSessions("app", origin, driver, () => time, "key");
  assert.equal(await gate.ensure(bot, state, async () => { writes++; }), false);
  const restarted = new HouseBotSessions("app", origin, driver, () => time, "key");
  assert.equal(await restarted.ensure({ ...bot, walletId: "second" }, state, async () => {}), false);
  assert.equal(calls, 1);
  assert.equal(writes, 1);
  assert.equal(state.cooldownUntil, time + 600_000);
});

test("unregistered bots and missing origins never initiate a login", async () => {
  const driver = { login: async () => assert.fail("must not log in"), verify: async () => claims() };
  const gate = new HouseBotSessions("app", origin, driver, () => time, "key");
  assert.equal(await gate.ensure({ ...bot, privyUserId: undefined }, empty(), async () => {}), false);
  const missingOrigin = new HouseBotSessions("app", "", driver, () => time, "key");
  assert.equal(await missingOrigin.ensure(bot, empty(), async () => {}), false);
});

test("encrypted sessions cannot be moved to another wallet even under the same user", async () => {
  const state = empty();
  const driver = { login: async () => ({ token: "token", claims: claims() }), verify: async () => claims() };
  const gate = new HouseBotSessions("app", origin, driver, () => time, "key");
  await gate.ensure(bot, state, async () => {});
  state.sessions.other = state.sessions.wallet;
  const restarted = new HouseBotSessions("app", origin, { ...driver, login: async () => { throw new Error("wallet ownership mismatch"); } }, () => time, "key");
  assert.equal(await restarted.ensure({ ...bot, walletId: "other" }, state, async () => {}), false);
});

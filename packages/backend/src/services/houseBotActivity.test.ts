import assert from "node:assert/strict";
import test from "node:test";
import { recordBotTask, botActivitySummary, pruneBotActivity, type BotActivityState } from "./houseBotActivity.js";
const now = Date.parse("2026-12-07T12:00:00Z");
const empty = (): BotActivityState => ({ completeSince: now, days: {}, receipts: {} });
test("counts distinct workers and confirmed tasks separately across UTC day, week and month", () => {
  const state = empty();
  recordBotTask(state, "A", "stake", "one", now);
  recordBotTask(state, "A", "createClash", "two", now);
  recordBotTask(state, "B", "claim", "three", now);
  recordBotTask(state, "C", "stake", "four", Date.parse("2026-12-06T23:59:59Z"));
  const report = botActivitySummary(state, now);
  assert.equal(report.today.workers, 2);
  assert.equal(report.today.confirmedTasks, 3);
  assert.equal(report.weekToDate.workers, 2); // Monday starts a new UTC week.
  assert.equal(report.monthToDate.workers, 3);
  assert.equal(report.last7Days.workers, 3);
  assert.equal(report.today.claims, 1);
});
test("receipt recovery is idempotent; approvals and already-claimed observations do not count", () => {
  const state = empty();
  assert.equal(recordBotTask(state, "A", "approve", "approval", now), false);
  assert.equal(recordBotTask(state, "A", "stake", "stake", now), true);
  assert.equal(recordBotTask(state, "A", "stake", "STAKE", now), false);
  assert.equal(botActivitySummary(state, now).today.confirmedTasks, 1);
});
test("history and receipt deduplication stay bounded without resetting current counts", () => {
  const state = empty();
  recordBotTask(state, "A", "claimVoid", "old", now - 40 * 86400_000);
  recordBotTask(state, "A", "stake", "current", now);
  pruneBotActivity(state, now);
  assert.equal(Object.keys(state.days).length, 1);
  assert.deepEqual(Object.keys(state.receipts), ["current"]);
  assert.equal(botActivitySummary(state, now).today.workers, 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { HouseBotStore, statePatch } from "./houseBotStore.js";

test("a missing durable journal refuses startup instead of resetting budgets", async () => {
  const store = new HouseBotStore({ rpc: async () => ({ error: { message: "missing seed" } }) } as any, "test");
  await assert.rejects(store.acquire(), /import the existing journal/);
  assert.equal(store.leased, false);
});

test("lease fencing prevents overlapping workers and preserves the journal during handoff", async () => {
  const row = { owner: "", state: { version: 2, pending: { requestId: "retained-request" } } as any };
  const db = { rpc: async (name: string, args: any) => {
    if (name.endsWith("acquire")) {
      if (row.owner && row.owner !== args.p_owner) return { data: null };
      row.owner = args.p_owner; return { data: structuredClone(row.state) };
    }
    if (row.owner !== args.p_owner) return { data: false };
    if (name.endsWith("release")) row.owner = "";
    if (name.endsWith("save_patch")) for (const op of args.p_patch) {
      let object = row.state;
      for (const key of op.path.slice(0, -1)) object = object[key];
      if (op.remove) delete object[op.path.at(-1)]; else object[op.path.at(-1)] = structuredClone(op.value);
    }
    return { data: true };
  } };
  const first = new HouseBotStore(db as any, "test");
  const second = new HouseBotStore(db as any, "test");
  try {
    assert.deepEqual(await first.acquire(), row.state);
    await assert.rejects(second.acquire(), /Another worker/);
    await first.save({ version: 2, pending: { requestId: "retained-request", hash: "receipt-pending" } });
    await first.release();
    const recovered = await second.acquire() as any;
    assert.equal(recovered.pending.requestId, "retained-request");
    assert.equal(recovered.pending.hash, "receipt-pending");
    await assert.rejects(first.save({ version: 2 }), /lease was lost/);
    assert.equal(first.leased, false);
    assert.equal(row.state.pending.hash, "receipt-pending");
  } finally { await first.release(); await second.release(); }
});

test("durable save errors block authorization and retain the old state", async () => {
  const store = new HouseBotStore({ rpc: async () => ({ error: { message: "offline" } }) } as any, "test");
  await assert.rejects(store.save({ pending: { requestId: "must-not-send" } }), /no transaction authorized/);
  assert.equal(store.leased, false);
});


test("journal patches append and update entries without re-uploading history", () => {
  const history = Array.from({ length: 1000 }, (_, i) => ({ id: i, status: "open" }));
  const before = { version: 2, stakes: history, pending: { requestId: "old" } };
  const after = structuredClone(before);
  after.stakes[10].status = "claimed";
  after.stakes.push({ id: 1000, status: "open" });
  after.pending = { requestId: "new" };
  const patch = statePatch(before, after);
  assert.equal(patch.length, 3);
  assert.ok(JSON.stringify(patch).length < 350);
  assert.ok(patch.some(op => op.path.join(".") === "stakes.1000"));
  assert.deepEqual(statePatch({ pending: { requestId: "a" } }, {}), [{ path: ["pending"], remove: true }]);
});

test("overlapping writes retain changes made while the first request is in flight", async () => {
  let finishFirst!: () => void;
  let enteredFirst!: () => void;
  const firstEntered = new Promise<void>(resolve => { enteredFirst = resolve; });
  const firstFinished = new Promise<void>(resolve => { finishFirst = resolve; });
  const row = { count: 0 };
  const patches: any[] = [];
  const store = new HouseBotStore({ rpc: async (name: string, args: any) => {
    if (name.endsWith("acquire")) return { data: structuredClone(row) };
    if (name.endsWith("save_patch")) {
      patches.push(args.p_patch);
      if (patches.length === 1) { enteredFirst(); await firstFinished; }
      for (const op of args.p_patch) row.count = op.value;
    }
    return { data: true };
  } } as any, "test");
  try {
    const state = await store.acquire() as { count: number };
    state.count = 1;
    const first = store.save(state);
    await firstEntered;
    state.count = 2;
    const second = store.save(state);
    finishFirst();
    await Promise.all([first, second]);
    assert.equal(row.count, 2);
    assert.equal(patches.length, 2);
  } finally { finishFirst(); await store.release(); }
});

test("an unsigned stake after a confirmed approval removes its old hash on the JSON wire", async () => {
  const row: any = { version: 2, pending: { requestId: "approval", hash: "approval-hash" } };
  const store = new HouseBotStore({ rpc: async (name: string, args: any) => {
    if (name.endsWith("acquire")) return { data: structuredClone(row) };
    if (name.endsWith("save_patch")) {
      const patch = JSON.parse(JSON.stringify(args.p_patch));
      for (const op of patch) {
        assert.ok(op.remove || Object.hasOwn(op, "value"), "every JSON patch needs a value or removal");
        if (op.remove) delete row.pending[op.path.at(-1)];
        else row.pending[op.path.at(-1)] = op.value;
      }
    }
    return { data: true };
  } } as any, "test");
  try {
    await store.acquire();
    await store.save({ version: 2, pending: { requestId: "stake", hash: undefined } });
    assert.deepEqual(row.pending, { requestId: "stake" });
  } finally { await store.release(); }
});

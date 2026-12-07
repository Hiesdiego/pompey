import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeFunctionResult, encodeEventTopics, encodeFunctionData, encodeAbiParameters, parseAbi, parseAbiParameters } from "viem";
import { STOCK_CREATION_ABI, CLASH_CREATION_ABI, CLASH_CREATED_EVENT_ABI, externalCreationCandidates } from "./houseBotCreation.js";

process.env.BACKEND_SIGNER_PRIVATE_KEY = `0x${"01".repeat(32)}`;
process.env.MARKET_FACTORY_ADDRESS = `0x${"11".repeat(20)}`;
process.env.HOUSE_BOTS_CLAIMS = "true";
process.env.HOUSE_BOT_SCAN_PAGE_SIZE = "20";
process.env.HOUSE_BOT_BALANCE_REFRESH_SECONDS = "3600";
process.env.HOUSE_BOT_ALLOW_REPEAT_STAKES = "true";
process.env.HOUSE_BOT_MAX_STAKES_PER_BOT_PER_TARGET_PER_DAY = "3";
process.env.STOCK_MARKET_FACTORY_ADDRESS = `0x${"44".repeat(20)}`;
process.env.ARENA_CLASH_FACTORY_ADDRESS = `0x${"55".repeat(20)}`;
const { HouseBotService, REGISTRY_READ_ABI } = await import("./houseBotService.js");
const address = `0x${"22".repeat(20)}` as const;
const factory = process.env.MARKET_FACTORY_ADDRESS as `0x${string}`;
const hash = `0x${"33".repeat(32)}` as const;

// Exercise the actual service methods with RPC and signing replaced at their
// boundaries. No network calls or real wallet operations occur in these tests.
function harness(): any {
  const service = Object.create(HouseBotService.prototype);
  service.state = { stakes: [], creations: [] };
  service.bots = [{ address, dormant: false, cfg: { walletId: "test-wallet" }, queue: { enqueue: (fn: () => Promise<unknown>) => fn() } }];
  service.claimCheckedAt = new WeakMap();
  service.allowanceCache = new Map();
  service.saveState = () => {};
  service.activeBots = () => service.bots;
  service.sessionGate = { ensure: async () => true };
  return service;
}

function record(index: number) {
  return { key: `crypto-market:${factory}:${index}`, targetId: String(index), surface: "crypto-market", contract: factory, seasonId: null, bot: address, outcome: 0, amountWei: "10000000000000000000", at: Date.now() - 3_600_000, status: "open" };
}

test("missing user sessions block stakes, creations, claims and approvals before any send", async () => {
  for (const method of ["stake", "createMarket", "createClash", "claim", "claimVoid", "approve"]) {
    const service = harness();
    service.sessionGate = { ensure: async () => false };
    service.publicClient = { getBalance: async () => assert.fail("must authenticate before RPC execution") };
    service.privy = { sendContractCall: async () => assert.fail("must not send without a session") };
    assert.equal(await service.sendAndConfirm(service.bots[0], { to: factory, abi: [], functionName: method, args: [] }), null);
    assert.equal(service.state.pending, undefined);
    assert.equal(service.state.activity, undefined);
  }
});

test("unsigned request recovery also requires a session and retains its idempotency key", async () => {
  const service = harness();
  service.state.pending = { bot: address, to: factory, data: "0x", requestId: "retained", requestedAt: Date.now() };
  service.sessionGate = { ensure: async () => false };
  service.privy = { sendEncodedCall: async () => assert.fail("must not resend without a session") };
  assert.equal(await service.reconcilePending(), false);
  assert.equal(service.state.pending.requestId, "retained");
});

test("named market tuples are decoded from viem arrays", async () => {
  const service = harness();
  service.publicClient = { readContract: async () => [true, 17n] };
  const result = await service.read("created market", { address: factory, abi: parseAbi(["function createdMarket(uint8,bytes) view returns (bool created,uint256 marketId)"]), functionName: "createdMarket", args: [3, "0x"] });
  assert.deepEqual(result, { created: true, marketId: 17n });
});

test("fixture ABI matches settled/end-time/voided order in ITickr.sol", () => {
  const data = encodeAbiParameters(parseAbiParameters("(uint16,uint16,uint8,uint64,uint64,uint64,bool,bool,uint64,bool)"), [[1, 2, 3, 100n, 500n, 200n, true, false, 400n, false]]);
  const fixture = decodeFunctionResult({ abi: REGISTRY_READ_ABI, functionName: "getFixture", data });
  assert.equal(fixture.settled, false);
  assert.equal(fixture.matchEndTimestamp, 400n);
  assert.equal(fixture.voided, false);
});

test("unsettled records do not starve later winners in the claim queue", async () => {
  const service = harness();
  service.state.stakes = Array.from({ length: 30 }, (_, index) => record(index));
  service.claimableStatus = async (entry: ReturnType<typeof record>) => entry.targetId === "25" ? "claimed" : "open";
  service.read = async () => false;
  let claims = 0;
  service.executeClaim = async () => { claims++; return true; };
  await service.claimSweep(Date.now());
  assert.equal(claims, 0);
  await service.claimSweep(Date.now() + 1000);
  assert.equal(claims, 1);
  assert.equal(service.state.stakes[25].status, "claimed");
});

test("already claimed positions close locally without another transaction", async () => {
  const service = harness();
  service.state.stakes = [record(1)];
  service.claimableStatus = async () => "claimed";
  service.read = async () => true;
  service.executeClaim = async () => assert.fail("must not send a duplicate claim");
  await service.claimSweep(Date.now());
  assert.equal(service.state.stakes[0].status, "claimed");
});

test("receipt timeout preserves the request and recovery restores the stake ledger once", async () => {
  const service = harness();
  let sends = 0;
  service.publicClient = { getBalance: async () => 10n ** 18n, simulateContract: async () => {}, waitForTransactionReceipt: async () => { throw new Error("timeout"); }, getTransactionReceipt: async () => ({ status: "success" }) };
  service.privy = { sendContractCall: async () => { sends++; return { hash, sponsored: false }; } };
  const call = { to: factory, abi: parseAbi(["function stake(uint256,uint256,uint256)"]), functionName: "stake", args: [9n, 1n, 100n] };
  assert.equal(await service.sendAndConfirm(service.bots[0], call), null);
  assert.equal(service.state.pending.hash, hash);
  assert.ok(service.state.pending.requestId);
  assert.equal(await service.sendAndConfirm(service.bots[0], call), null);
  assert.equal(sends, 1);
  assert.equal(await service.reconcilePending(), true);
  assert.equal(service.state.stakes.length, 1);
  assert.equal(service.state.stakes[0].targetId, "9");
  assert.equal(service.state.stakes[0].outcome, 1);
  assert.equal(service.state.pending, undefined);
  await service.reconcilePending();
  assert.equal(service.state.stakes.length, 1);
  assert.equal(Object.values(service.state.activity.days)[0] && service.state.activity.receipts[hash] > 0, true);
});

test("voided creator seed is recognized as returned without sending claim", async () => {
  const service = harness();
  service.state.creations = [{ key: "creation", factory, templateId: 3, params: "0x", expectedMarketId: "1", at: Date.now() - 3_600_000, status: "open" }];
  service.read = async (_label: string, call: { functionName: string }) => call.functionName === "createdMarket" ? { created: true, marketId: 12n } : { state: 2 };
  service.sendAndConfirm = async () => assert.fail("seed was returned by finalizeVoid");
  await service.claimSweep(Date.now());
  assert.equal(service.state.creations[0].expectedMarketId, "12");
  assert.equal(service.state.creations[0].status, "seed-recovered");
});

test("fixture scans batch reads and keep season identities separate", async () => {
  const service = harness();
  service.terminalTargets = new Set(["crypto-fixture:6:1"]);
  service.read = async () => 3n;
  let calls = 0;
  service.publicClient = { multicall: async (request: { contracts: unknown[] }) => {
    calls++;
    assert.equal(request.contracts.length, 6);
    return [
      { status: "success", result: { settled: true, voided: false } }, { status: "success", result: false },
      { status: "success", result: { settled: false, voided: false, totalHome: 10n, totalDraw: 0n, totalAway: 0n } }, { status: "success", result: true },
      { status: "success", result: { settled: false, voided: false, totalHome: 0n, totalDraw: 0n, totalAway: 0n } }, { status: "success", result: false },
    ];
  } };
  const result = await service.scanFixtures({ surface: "crypto-fixture", registry: factory, pool: factory, seasonId: 7n, stock: false });
  assert.equal(calls, 1);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].key, "crypto-fixture:7:1");
  assert.deepEqual(result.candidates[0].totals, [10n, 0n, 0n]);
});

test("scan pages stay bounded, wrap fairly and persist their cursor", () => {
  const service = harness();
  const first = service.scanIds("market", 53n);
  assert.equal(first.length, 20);
  assert.equal(first[0], 33n);
  const second = service.scanIds("market", 53n);
  assert.equal(second[0], 0n);
  const restarted = harness();
  restarted.state.scanCursors = service.state.scanCursors;
  assert.equal(restarted.scanIds("market", 53n)[0], 20n);
});

test("150 wallets refresh in eight serial batches and stay cached for an hour", async () => {
  const service = harness();
  service.bots = Array.from({ length: 150 }, () => ({ address, tickBalanceWei: 0n, ethBalanceWei: 0n }));
  service.setDormant = (bot: any, dormant: boolean) => { bot.dormant = dormant; };
  let batches = 0;
  service.publicClient = { multicall: async (request: { contracts: { functionName: string }[] }) => {
    batches++;
    assert.ok(request.contracts.length <= 40);
    service.lastRpcAt = 0;
    return request.contracts.map(() => ({ status: "success", result: 10n ** 18n }));
  } };
  await service.refreshBalancesAndAllowances([factory]);
  assert.equal(batches, 8);
  await service.refreshBalancesAndAllowances([factory]);
  assert.equal(batches, 8);
  assert.ok(service.bots.every((bot: any) => !bot.dormant));
});

test("a failed balance batch does not fan out to individual wallet reads", async () => {
  const service = harness();
  let singles = 0;
  service.publicClient = { multicall: async () => { throw new Error("RPC unavailable"); }, getBalance: async () => { singles++; return 0n; } };
  await assert.rejects(service.refreshBalancesAndAllowances([factory]), /RPC unavailable/);
  assert.equal(singles, 0);
});

test("partial balance failures retain funded wallets and retry before the hourly cache expires", async () => {
  const service = harness();
  service.bots = [{ address, dormant: false, tickBalanceWei: 65000n, ethBalanceWei: 600000000000000n }];
  service.batchRead = async () => [null, null];
  service.setDormant = () => assert.fail("unknown balances must not cause dormancy");
  await service.refreshBalancesAndAllowances([]);
  assert.equal(service.bots[0].tickBalanceWei, 65000n);
  assert.equal(service.bots[0].ethBalanceWei, 600000000000000n);
  assert.equal(service.bots[0].dormant, false);
  assert.ok(Date.now() - service.lastBalanceRefreshAt >= 3500000);
});

test("a confirmed zero gas balance still puts a wallet to sleep", async () => {
  const service = harness();
  service.bots[0].ethBalanceWei = 600000000000000n;
  service.batchRead = async () => [65000n, 0n];
  service.setDormant = (bot: any, dormant: boolean) => { bot.dormant = dormant; };
  await service.refreshBalancesAndAllowances([]);
  assert.equal(service.bots[0].dormant, true);
});

test("recent clash discovery revisits new ids without abandoning bounded older pages", () => {
  const service = harness();
  service.state.scanCursors = { clashes: "0" };
  const first = service.scanIds("clashes", 120n, true);
  assert.equal(first.length, 20);
  assert.ok(first.includes(119n));
  assert.ok(first.includes(0n));
  const next = service.scanIds("clashes", 121n, true);
  assert.equal(next.length, 20);
  assert.ok(next.includes(120n));
  assert.ok(next.includes(5n));
  assert.equal(new Set(next.map(String)).size, 20);
});

test("allowances are read only for the selected bot and then reused", async () => {
  const service = harness();
  let reads = 0;
  service.read = async () => { reads++; return 2n ** 256n - 1n; };
  service.sendAndConfirm = async () => assert.fail("existing approval must be reused");
  assert.equal(await service.ensureAllowance(service.bots[0], factory, 10n), true);
  assert.equal(await service.ensureAllowance(service.bots[0], factory, 20n), true);
  assert.equal(reads, 1);
});

test("stock and clash creations recover canonical ids after a receipt interruption", async () => {
  const now = Date.UTC(2026, 11, 5);
  const stock = { contractAddress: address, symbol: "TEST", navPrice: "20", navUpdatedAt: new Date(now).toISOString(), hasNav: true } as any;
  const meme = { address: `0x${"66".repeat(20)}`, symbol: "MEME", pairedStock: { address }, creationEnabled: true, priceUsd: 1, liquidityUsd: 6000 } as any;
  const rows = externalCreationCandidates([stock], [meme], process.env.STOCK_MARKET_FACTORY_ADDRESS as any, process.env.ARENA_CLASH_FACTORY_ADDRESS as any, now);
  for (const candidate of rows) {
    const service = harness();
    const abi = candidate.surface === "clash" ? CLASH_CREATION_ABI : STOCK_CREATION_ABI;
    const data = encodeFunctionData({ abi, functionName: candidate.surface === "clash" ? "createClash" : "createMarket", args: [...candidate.terms!, "Test participant"] as any });
    service.state.pending = { bot: address, to: candidate.factory, data, hash, requestedAt: now, requestId: "test" };
    const logs = candidate.surface === "clash" ? [{ address: candidate.factory, topics: encodeEventTopics({ abi: CLASH_CREATED_EVENT_ABI, eventName: "ClashCreated", args: { clashId: 71n, memeToken: candidate.terms![0] as `0x${string}`, creator: address } }),
      data: encodeAbiParameters(parseAbiParameters("address,string,uint8,string,string,uint64,uint64,uint64,bool"), [candidate.terms![3] as any, candidate.terms![1] as string, candidate.terms![2] as number, candidate.terms![4] as string, "Test participant", 1000n, 4600n, 3600n, false]) }] : [];
    service.publicClient = { getTransactionReceipt: async () => ({ status: "success", logs }) };
    service.read = async (_label: string, request: any) => {
      assert.equal(request.functionName, candidate.surface === "clash" ? "createdClash" : "createdMarket");
      assert.deepEqual(request.args, candidate.surface === "clash" ? [candidate.terms![0], candidate.terms![3], candidate.terms![5]] : [candidate.terms![0], candidate.terms![2], candidate.terms![3], candidate.terms![4]]);
      return { created: true, marketId: 71n };
    };
    assert.equal(await service.reconcilePending(), true);
    assert.equal(service.state.creations.length, 1);
    assert.equal(service.state.creations[0].surface, candidate.surface);
    assert.equal(service.state.creations[0].expectedMarketId, "71");
    assert.equal(service.state.pending, undefined);
    await service.reconcilePending();
    assert.equal(service.state.creations.length, 1);
  }
});

test("unhealthy cached metadata cannot create candidates", async () => {
  const service = harness();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ stocks: [{ hasNav: true }], feedHealthy: false }));
    assert.deepEqual(await service.cachedCreationData("/api/stocks/list", "stocks"), []);
    globalThis.fetch = async () => new Response(JSON.stringify({ stocks: [{ hasNav: true }] }));
    assert.deepEqual(await service.cachedCreationData("/api/stocks/list", "stocks"), []);
  } finally { globalThis.fetch = originalFetch; }
});

test("funded outcomes remain discoverable across fixtures, direct market reads and cached markets", async () => {
  const service = harness();
  service.terminalTargets = new Set();
  service.lastRpcAt = 0;
  service.read = async () => 1n;
  service.publicClient = { multicall: async () => [
    { status: "success", result: { settled: false, voided: false, totalHome: 100n, totalDraw: 20n, totalAway: 10n } },
    { status: "success", result: true },
  ] };
  for (const stock of [false, true]) {
    const group = await service.scanFixtures({ surface: stock ? "stock-fixture" : "crypto-fixture", registry: factory, pool: factory, seasonId: 1n, stock });
    assert.equal(group.candidates.length, 1);
    assert.deepEqual(group.candidates[0].totals, [100n, 20n, 10n]);
  }
  service.batchRead = async () => [100n, 20n];
  for (const surface of ["crypto-market", "stock-market", "clash"]) {
    const result = await service.candidateTotals([{ surface, key: `${surface}:1`, targetId: 1n, closesAtMs: Date.now() + 10000, outcomeCount: 2, address: factory, abi: [] }]);
    assert.equal(result.length, 1);
  }
  service.chainCache = { getMarkets: async () => ({ markets: [{ id: "1", state: 0, bettingCloseTime: Math.floor(Date.now() / 1000) + 10000, outcomeTotals: ["100", "20"] }] }) };
  assert.equal((await service.scanMarketsViaCache(factory)).candidates.length, 1);
});

test("a bot can add to its position, but persisted attempts cap retries after restart", () => {
  const service = harness();
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  service.state.actionsByDay = {};
  service.state.actionsByBotDay = {};
  const bot = service.bots[0];
  bot.tickBalanceWei = 1000n * 10n ** 18n;
  const entry = { ...record(1), at: now - 1000 };
  service.state.stakes = [entry];
  const fill = { key: entry.key, surface: entry.surface, targetId: 1n, outcome: 0, amountWei: 25n * 10n ** 18n };
  assert.equal(service.pickBot(day, fill), bot);
  assert.equal(service.botTargetAttempts(day, fill.key, address), 1);
  service.recordStakeAttempt(day, fill, bot, now);
  assert.equal(service.botTargetAttempts(day, fill.key, address), 2);
  const restarted = harness();
  restarted.state = JSON.parse(JSON.stringify(service.state));
  restarted.bots = service.bots;
  assert.equal(restarted.pickBot(day, fill), bot);
  restarted.recordStakeAttempt(day, fill, bot, now + 1);
  assert.equal(restarted.pickBot(day, fill), null);
  assert.equal(restarted.state.lastStakeAttemptByKey[fill.key], now + 1);
  assert.equal(restarted.botTargetAttempts("2099-01-01", fill.key, address), 0);
});

test("one aggregate claim closes all repeat stake entries without duplicate sends", async () => {
  const service = harness();
  service.state.stakes = [record(1), record(1), record(1)];
  service.claimableStatus = async () => "claimed";
  service.read = async () => false;
  let claims = 0;
  service.executeClaim = async () => { claims++; return true; };
  await service.claimSweep(Date.now());
  assert.equal(claims, 1);
  assert.ok(service.state.stakes.every((s: any) => s.status === "claimed"));
});


test("historical clashes use active eligibility and keep their original settlement id", async () => {
  const service = harness();
  const params = encodeAbiParameters(parseAbiParameters("address,string,uint8,address,string,uint64,bool"), [address, "MEME", 0, factory, "STOCK", 3600n, false]);
  const request = service.creationLookupRequest({ factory, surface: "clash", params, templateId: -1 }, true);
  assert.equal(request.functionName, "activeClash");
  service.state.creations = [{ surface: "clash", key: "old-clash", factory, params, templateId: -1, expectedMarketId: "7", at: Date.now() - 3600000, status: "open" }];
  service.read = async (_label: string, call: any) => {
    assert.equal(call.functionName, "clashSettlement");
    assert.deepEqual(call.args, [7n]);
    return { state: 2 };
  };
  await service.claimSweep(Date.now());
  assert.equal(service.state.creations[0].expectedMarketId, "7");
  assert.equal(service.state.creations[0].status, "seed-recovered");
});

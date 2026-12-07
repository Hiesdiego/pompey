/** Read-only by default. Set ARENA_UPGRADE_EXECUTE to the exact proxy address
 * to deploy the implementation and execute the owner-only UUPS upgrade.
 * Never initialize an existing proxy again. See docs/arena-cup-v2-rollout.md.
 */
import { network } from "hardhat";
import { getContract, isAddress, parseAbi, keccak256, encodeAbiParameters, parseAbiParameters } from "viem";

const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" as const;

async function main() {
  const configuredProxy = process.env.ARENA_CLASH_FACTORY_ADDRESS;
  if (!configuredProxy || !isAddress(configuredProxy)) throw new Error("Set ARENA_CLASH_FACTORY_ADDRESS to the existing proxy");
  const proxy: `0x${string}` = configuredProxy;
  const networkName = process.env.ARENA_UPGRADE_NETWORK ?? "baseSepolia";
  if (networkName !== "baseSepolia" && networkName !== "base") throw new Error("Unsupported network");
  const { viem } = await network.create(networkName);
  const client = await viem.getPublicClient();
  const slot = await client.getStorageAt({ address: proxy, slot: IMPLEMENTATION_SLOT });
  if (!slot || BigInt(slot) === 0n) throw new Error("Target has no ERC-1967 implementation; stop and plan a migration");
  const implementation = `0x${slot.slice(-40)}` as `0x${string}`;
  const uuid = await client.readContract({ address: implementation,
    abi: parseAbi(["function proxiableUUID() view returns (bytes32)"]), functionName: "proxiableUUID" });
  if (uuid !== IMPLEMENTATION_SLOT) throw new Error("Target is not a UUPS implementation");
  const abi = parseAbi([
    "function owner() view returns (address)", "function resolver() view returns (address)",
    "function treasury() view returns (address)", "function tick() view returns (address)",
    "function clashCount() view returns (uint256)",
    "function upgradeToAndCall(address implementation, bytes data) payable",
  ]);
  const read = getContract({ address: proxy, abi, client });
  const owner = await read.read.owner();
  const count = await read.read.clashCount();
  const wiring = await Promise.all([read.read.resolver(), read.read.treasury(), read.read.tick()]);
  console.log(JSON.stringify({ proxy, implementation, owner, clashes: count.toString(), network: networkName,
    upgrade: "UUPS v2; preserves legacy createClash and all existing schedules; no initializer" }, null, 2));
  if (process.env.ARENA_UPGRADE_EXECUTE?.toLowerCase() !== proxy.toLowerCase()) {
    console.log("Preflight only. No transaction sent.");
    return;
  }
  const [wallet] = await viem.getWalletClients();
  if (!wallet?.account || wallet.account.address.toLowerCase() !== owner.toLowerCase()) {
    throw new Error("The configured signer must be the existing proxy owner");
  }
  // Snapshot every existing market, including its funds, recorded prices and schedule.
  // Briefly pause backend writes for this operation; claims may continue on-chain.
  const infoAbi = parseAbi([
    "function clashInfo(uint256) view returns (address,string,uint8,address,string,address,string,uint64,uint64,uint64,bool,uint8)",
    "function clashSettlement(uint256) view returns (uint256,uint256,uint8,uint256,uint256,uint256,uint256,uint256,uint256)",
  ]);
  async function snapshot() {
    const hashes: string[] = [];
    for (let id = 0n; id < count; id++) {
      const info = await client.readContract({ address: proxy, abi: infoAbi, functionName: "clashInfo", args: [id] });
      const settlement = await client.readContract({ address: proxy, abi: infoAbi, functionName: "clashSettlement", args: [id] });
      hashes.push(keccak256(encodeAbiParameters(parseAbiParameters("address,string,uint8,address,string,address,string,uint64,uint64,uint64,bool,uint8,uint256,uint256,uint8,uint256,uint256,uint256,uint256,uint256,uint256"), [...info, ...settlement])));
    }
    return hashes;
  }
  const before = await snapshot();
  const next = await viem.deployContract("MemeClashFactory");
  console.log(`Implementation deployed: ${next.address}`);
  const factory = getContract({ address: proxy, abi, client: { public: client, wallet } });
  const hash = await factory.write.upgradeToAndCall([next.address, "0x"]);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`Upgrade reverted: ${hash}`);
  const version = await client.readContract({ address: proxy, abi: parseAbi(["function cupRulesVersion() view returns (uint256)"]), functionName: "cupRulesVersion" });
  if (version !== 2n) throw new Error("Proxy did not report cup rules v2");
  const after = await snapshot();
  if (before.some((value, i) => value !== after[i])) throw new Error("Existing market changed during upgrade; keep v2 activation disabled and investigate concurrent writes");
  if (await read.read.owner() !== owner || (await read.read.clashCount()) < count) throw new Error("Owner/count verification failed");
  const afterWiring = await Promise.all([read.read.resolver(), read.read.treasury(), read.read.tick()]);
  if (wiring.some((value, i) => value !== afterWiring[i])) throw new Error("Factory wiring changed");
  console.log(`Upgrade confirmed: ${hash}. Proxy address unchanged; ${count} existing markets verified.`);
  console.log("Activate v2 only for a future Monday after applying the DB migration and deploying the versioned backend.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

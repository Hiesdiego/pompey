import { createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as dotenv, parse } from 'dotenv';
import { PrivyClient, generateP256KeyPair } from '@privy-io/node';
import { createPublicClient, createWalletClient, http, fallback, parseEther, parseUnits, formatEther, encodeFunctionData, parseAbi, keccak256, verifyMessage } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import { estimateTotalFee } from 'viem/op-stack';
import { botIdentity } from './house-bots-identities.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv({ path: resolve(root, '.env'), quiet: true });
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  if (i >= 0 && (!args[i + 1] || args[i + 1].startsWith('--'))) throw new Error(`Missing value for ${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const env = (name) => process.env[name]?.trim() ?? '';
const registryPath = resolve(root, 'house-bots-privy.json');
const secretsPath = resolve(root, 'house-bots-privy.env');
const registry = existsSync(registryPath) ? JSON.parse(readFileSync(registryPath, 'utf8')) : { version: 1, bots: [], reservedWei: '0' };
if (registry.version !== 1 || !Array.isArray(registry.bots) || registry.bots.length > 150) throw new Error('Invalid bot registry; refusing to reset funding history');
const rpc = env('BASE_SEPOLIA_RPC_URL') || 'https://base-sepolia-rpc.publicnode.com';
const chain = baseSepolia;
const transport = () => fallback([...new Set([rpc, env('FALLBACK_RPC_URL'), 'https://base-sepolia-rpc.publicnode.com'].filter(Boolean))].map(url => http(url, { timeout: 20_000, retryCount: 1 })));
const publicClient = createPublicClient({ chain, transport: transport() });
const save = () => {
  writeFileSync(`${registryPath}.tmp`, JSON.stringify(registry, null, 2), { mode: 0o600 });
  renameSync(`${registryPath}.tmp`, registryPath);
};
const CAP = parseEther('0.1');
const DISTRIBUTION = parseEther('0.09');
const token = env('TICK_TOKEN_ADDRESS') || '0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b';
const abi = parseAbi(['function owner() view returns (address)', 'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function mint(address,uint256)', 'function transfer(address,uint256) returns (bool)']);

async function receipt(hash) {
  const result = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000, pollingInterval: 1_000 });
  if (result.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
}

// Reserve before broadcast. An ambiguous result leaves a signed transaction in
// the journal; rerunning rebroadcasts the identical transaction and nonce.
async function recover() {
  if (!registry.pending) return;
  const { hash, serialized } = registry.pending;
  try { await publicClient.getTransactionReceipt({ hash }); }
  catch { await publicClient.sendRawTransaction({ serializedTransaction: serialized }); }
  const confirmed = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000, pollingInterval: 1_000 });
  delete registry.pending;
  save();
  if (confirmed.status !== 'success') throw new Error(`Previous transaction reverted: ${hash}; reservation retained`);
}

async function send(account, request) {
  await recover();
  const wallet = createWalletClient({ account, chain, transport: transport() });
  const prepared = await wallet.prepareTransactionRequest({ ...request, account });
  prepared.gas = prepared.gas * 12n / 10n;
  const estimate = await estimateTotalFee(publicClient, { ...request, account });
  const executionCeiling = prepared.gas * (prepared.maxFeePerGas ?? prepared.gasPrice ?? 0n);
  const reserve = (request.value ?? 0n) + executionCeiling + estimate * 4n;
  if (BigInt(registry.reservedWei) + reserve > CAP) throw new Error('Fleet setup budget exhausted (0.1 ETH including reserved setup fees)');
  const serialized = await account.signTransaction(prepared);
  const hash = keccak256(serialized);
  registry.reservedWei = (BigInt(registry.reservedWei) + reserve).toString();
  registry.pending = { hash, serialized };
  save();
  await publicClient.sendRawTransaction({ serializedTransaction: serialized });
  await receipt(hash);
  delete registry.pending;
  save();
  console.log(`Confirmed ${hash}; reserved setup budget ${formatEther(BigInt(registry.reservedWei))}/0.1 ETH`);
}

function authorizationKey() {
  if (existsSync(secretsPath)) {
    const values = parse(readFileSync(secretsPath));
    for (const name of ['PRIVY_AUTHORIZATION_PRIVATE_KEY', 'PRIVY_AUTHORIZATION_PUBLIC_KEY']) {
      if (!env(name) && values[name]) process.env[name] = values[name];
    }
  }
  const existing = env('PRIVY_AUTHORIZATION_PRIVATE_KEY');
  if (existing) {
    const publicKey = env('PRIVY_AUTHORIZATION_PUBLIC_KEY') || createPublicKey(createPrivateKey({ key: Buffer.from(existing.replace(/^wallet-auth:/, ''), 'base64'), format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' }).toString('base64');
    return { publicKey };
  }
  if (registry.bots.length) throw new Error('Authorization key missing for existing wallets; restore it before continuing');
  const pair = generateP256KeyPair();
  writeFileSync(secretsPath, `PRIVY_AUTHORIZATION_PRIVATE_KEY=${pair.privateKey}\nPRIVY_AUTHORIZATION_PUBLIC_KEY=${pair.publicKey}\n`, { mode: 0o600, flag: 'wx' });
  console.log('Generated authorization key in ignored house-bots-privy.env. Back it up securely.');
  return pair;
}

async function provision() {
  const count = Number(opt('--count', '150'));
  if (!Number.isInteger(count) || count < 1 || count > 150) throw new Error('--count must be 1..150');
  if (!env('PRIVY_APP_ID') || !env('PRIVY_APP_SECRET')) throw new Error('Fill PRIVY_APP_ID and PRIVY_APP_SECRET in packages/backend/.env');
  const privy = new PrivyClient({ appId: env('PRIVY_APP_ID'), appSecret: env('PRIVY_APP_SECRET') });
  const { publicKey } = authorizationKey();
  let ownership = { owner: { public_key: publicKey } };
  if (env('PRIVY_AUTHORIZATION_ID')) {
    const quorum = await privy.keyQuorums().get(env('PRIVY_AUTHORIZATION_ID'));
    if ((quorum.authorization_threshold ?? 1) !== 1 || !quorum.authorization_keys.some(key => key.public_key === publicKey)) {
      throw new Error('Configured authorization quorum cannot be controlled by the supplied single private key');
    }
    ownership = { owner_id: quorum.id };
    console.log('Verified authorization key belongs to the configured quorum (threshold 1).');
  }
  for (let index = registry.bots.length; index < count; index++) {
    const identity = botIdentity(index);
    const externalId = `tickr-base-sepolia-house-bot-${index}`;
    // External ID recovers a wallet created before a local crash.
    let wallet;
    try { wallet = await privy.wallets().get(`ext_wal_${externalId}`); }
    catch (error) { if (error.status !== 404) throw error; }
    wallet ??= await privy.wallets().create({ chain_type: 'ethereum', ...ownership, external_id: externalId, display_name: identity.displayName, ...(env('HOUSE_BOTS_POLICY_ID') ? { policy_ids: [env('HOUSE_BOTS_POLICY_ID')] } : {}) });
    if (env('PRIVY_AUTHORIZATION_ID') && wallet.owner_id !== env('PRIVY_AUTHORIZATION_ID')) throw new Error('Wallet owner differs from the configured authorization quorum');
    registry.bots.push({ walletId: wallet.id, address: wallet.address.toLowerCase(), ...identity, favouriteTeamId: index % 20, bio: 'Automated testnet house participant.' });
    save();
    console.log(`Created ${index + 1}/${count}: ${wallet.address}`);
  }
  console.log(`Registered ${registry.bots.length} Base Sepolia house bots. Registry loads automatically at backend startup.`);
}

async function fund() {
  if (!registry.bots.length) throw new Error('Provision wallets first');
  const signer = privateKeyToAccount(env('BACKEND_SIGNER_PRIVATE_KEY'));
  // Fixed allocation based on the full fleet prevents small phased runs from
  // consuming all funding before the remaining wallets are registered.
  const target = DISTRIBUTION / 150n;
  const plan = [];
  const ethAbi = parseAbi(['function getEthBalance(address) view returns(uint256)']);
  const balances = await publicClient.multicall({ contracts: registry.bots.map(bot => ({ address: chain.contracts.multicall3.address, abi: ethAbi, functionName: 'getEthBalance', args: [bot.address] })), allowFailure: false });
  for (let index = 0; index < registry.bots.length; index++) {
    const bot = registry.bots[index];
    const balance = balances[index];
    if (balance < target) plan.push({ to: bot.address, value: target - balance });
  }
  const total = plan.reduce((sum, item) => sum + item.value, 0n);
  console.log(`Gas plan: ${plan.length} transfers, ${formatEther(total)} ETH; target ${formatEther(target)} per bot.`);
  if (!flag('--execute')) return;
  for (const request of plan) await send(signer, request);
}

async function tokens() {
  if (!registry.bots.length) throw new Error('Provision wallets first');
  const target = parseUnits(opt('--mint-amount', '65000'), 18);
  if (target <= 0n) throw new Error('Initial allocation must be positive');
  const signer = privateKeyToAccount(env('TICK_OWNER_PRIVATE_KEY') || env('BACKEND_SIGNER_PRIVATE_KEY'));
  const owner = await publicClient.readContract({ address: token, abi, functionName: 'owner' });
  const supply = await publicClient.readContract({ address: token, abi, functionName: 'totalSupply' });
  const treasuryBalance = await publicClient.readContract({ address: token, abi, functionName: 'balanceOf', args: [signer.address] });
  const canMint = flag('--allow-mint') && !flag('--transfer-only') && owner.toLowerCase() === signer.address.toLowerCase() && treasuryBalance < target * BigInt(registry.bots.length);
  const plan = [];
  for (const bot of registry.bots) {
    const balance = await publicClient.readContract({ address: token, abi, functionName: 'balanceOf', args: [bot.address] });
    if (balance < target) plan.push({ address: bot.address, amount: target - balance });
  }
  const needed = plan.reduce((sum, item) => sum + item.amount, 0n);
  if (needed > supply) throw new Error('Fleet allocation exceeds existing total supply; choose a smaller --mint-amount');
  console.log(`TICK plan: ${plan.length} wallets, target ${formatEther(target)} each, mode ${canMint ? 'owner mint' : 'treasury transfer'}.`);
  if (!canMint) {
    const balance = await publicClient.readContract({ address: token, abi, functionName: 'balanceOf', args: [signer.address] });
    if (balance < needed) throw new Error('Signer is not token owner and has insufficient TICK; configure TICK_OWNER_PRIVATE_KEY locally');
  }
  if (!flag('--execute')) return;
  for (const item of plan) await send(signer, { to: token, data: encodeFunctionData({ abi, functionName: canMint ? 'mint' : 'transfer', args: [item.address, item.amount] }) });
}

async function verifyControl() {
  if (!registry.bots.length) throw new Error('Provision a wallet first');
  authorizationKey();
  const privy = new PrivyClient({ appId: env('PRIVY_APP_ID'), appSecret: env('PRIVY_APP_SECRET') });
  const message = 'TICKR Base Sepolia house bot wallet control verification';
  for (const bot of registry.bots) {
    const response = await privy.wallets().ethereum().signMessage(bot.walletId, { message, authorization_context: { authorization_private_keys: [env('PRIVY_AUTHORIZATION_PRIVATE_KEY')] } });
    if (!(await verifyMessage({ address: bot.address, message, signature: response.signature }))) throw new Error('Wallet control verification failed');
  }
  console.log(`Verified signing control for all ${registry.bots.length} registered bots; no onchain transaction sent.`);
}

async function status() {
  const blockNumber = await publicClient.getBlockNumber();
  const ethAbi = parseAbi(['function getEthBalance(address) view returns(uint256)']);
  const [ticks, eth, supply] = await Promise.all([
    publicClient.multicall({ contracts: registry.bots.map(bot => ({ address: token, abi, functionName: 'balanceOf', args: [bot.address] })), allowFailure: false, blockNumber }),
    publicClient.multicall({ contracts: registry.bots.map(bot => ({ address: chain.contracts.multicall3.address, abi: ethAbi, functionName: 'getEthBalance', args: [bot.address] })), allowFailure: false, blockNumber }),
    publicClient.readContract({ address: token, abi, functionName: 'totalSupply', blockNumber }),
  ]);
  const tickTarget = parseUnits(opt('--mint-amount', '65000'), 18);
  const ethTarget = DISTRIBUTION / 150n;
  const sum = values => values.reduce((total, value) => total + value, 0n);
  const report = { chainId: 84532, blockNumber: blockNumber.toString(), walletCount: registry.bots.length, tickFundedWallets: ticks.filter(value => value >= tickTarget).length, gasFundedWallets: eth.filter(value => value >= ethTarget).length, ticksPerWalletTarget: formatEther(tickTarget), ethPerWalletTarget: formatEther(ethTarget), totalBotTicks: formatEther(sum(ticks)), totalBotEth: formatEther(sum(eth)), totalTickSupply: formatEther(supply), reservedSetupEth: formatEther(BigInt(registry.reservedWei)), pendingSetupTransaction: !!registry.pending, checkedAt: new Date().toISOString() };
  mkdirSync(resolve(root, 'data'), { recursive: true });
  writeFileSync(resolve(root, 'data/house-bots-funding-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  if (flag('--verify-funded') && (registry.bots.length !== 150 || report.tickFundedWallets !== 150 || report.gasFundedWallets !== 150 || registry.pending)) throw new Error('Not all 150 wallets have confirmed initial funding');
}

async function main() {
  if ((env('TICKR_CHAIN_ENV') || 'testnet') !== 'testnet') throw new Error('House bots are restricted to Base Sepolia');
  if (await publicClient.getChainId() !== 84532) throw new Error('RPC is not Base Sepolia');
  if (flag('--execute')) await recover();
  if (flag('--fund-gas')) return fund();
  if (flag('--mint')) return tokens();
  if (flag('--verify-control')) return verifyControl();
  if (flag('--status') || flag('--verify-funded')) return status();
  return provision();
}

mkdirSync(root, { recursive: true });
const lockPath = `${registryPath}.lock`;
let lock;
try {
  lock = openSync(lockPath, 'wx', 0o600);
  await main();
} catch (error) {
  console.error(error instanceof Error ? String(error.shortMessage || error.message).split('\n')[0] : 'Bot setup failed');
  process.exitCode = 1;
} finally {
  if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
}

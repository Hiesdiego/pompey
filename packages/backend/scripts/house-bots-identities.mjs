import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Fictional display names; automation remains recorded in the bio and metadata.
const firstNames = ['Ada', 'Amara', 'Arjun', 'Avery', 'Chloe', 'Daniel', 'Elena', 'Ethan', 'Imani', 'Jonah', 'Lena', 'Maya', 'Noah', 'Sofia', 'Zara'];
const surnames = ['Brooks', 'Chen', 'Cole', 'Davis', 'Hayes', 'Kim', 'Morgan', 'Patel', 'Reed', 'Silva'];
export function botIdentity(index) {
  if (!Number.isInteger(index) || index < 0 || index >= 150) throw new Error('Bot index must be 0..149');
  const slot = index * 37 % 150;
  const first = firstNames[slot % firstNames.length];
  const last = surnames[Math.floor(slot / firstNames.length)];
  return { displayName: `${first} ${last}`, username: `${first}_${last}`.toLowerCase() };
}

export function metadataFor(bot) {
  return { automated: true, account_type: 'house_bot', network: 'base-sepolia', username: bot.username, display_name: bot.displayName, wallet_id: bot.walletId };
}

export function assertUserWallet(user, bot) {
  if (!user.linked_accounts?.some(account => account.type === 'wallet' && account.address?.toLowerCase() === bot.address.toLowerCase())) {
    throw new Error('Privy user is not linked to the expected funded wallet');
  }
  if (user.custom_metadata?.account_type !== 'house_bot' || user.custom_metadata?.wallet_id !== bot.walletId) {
    throw new Error('Existing user lacks matching bot ownership metadata; refusing to overwrite');
  }
}

export function registrationCapacity(userLimit, reservedSlots, totalUsers) {
  if (!Number.isInteger(userLimit) || userLimit <= 0 || !Number.isInteger(reservedSlots) || reservedSlots < 10 || !Number.isInteger(totalUsers) || totalUsers < 0) throw new Error('Set a valid user limit and reserve at least ten slots');
  return Math.max(0, userLimit - reservedSlots - totalUsers);
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { config, parse } = await import('dotenv');
  config({ path: resolve(root, '.env'), quiet: true });
  const env = name => process.env[name]?.trim() ?? '';
  if ((env('TICKR_CHAIN_ENV') || 'testnet') !== 'testnet') throw new Error('Bot identities are restricted to testnet');
  if (env('HOUSE_BOT_WALLETS_JSON')) throw new Error('Use the file registry for identity migration; remove the overriding HOUSE_BOT_WALLETS_JSON first');
  const registryPath = resolve(root, 'house-bots-privy.json');
  const lockPath = `${registryPath}.lock`;
  let lock;
  try {
    lock = openSync(lockPath, 'wx', 0o600);
    const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
    if (registry.version !== 1 || !Array.isArray(registry.bots) || !registry.bots.length || registry.bots.length > 150) throw new Error('Invalid wallet registry');
    if (new Set(registry.bots.map(bot => bot.address.toLowerCase())).size !== registry.bots.length) throw new Error('Duplicate wallet addresses');
    const save = async () => {
      writeFileSync(`${registryPath}.tmp`, JSON.stringify(registry, null, 2), { mode: 0o600 });
      for (let attempt = 0; ; attempt++) {
        try { renameSync(`${registryPath}.tmp`, registryPath); return; }
        catch (error) {
          // Windows readers/virus scanners can briefly lock the destination.
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 9) throw error;
          await new Promise(resolve => setTimeout(resolve, Math.min(100 * (attempt + 1), 500)));
        }
      }
    };
    const execute = process.argv.includes('--execute');
    const verify = process.argv.includes('--verify');
    const registerUsers = !process.argv.includes('--rename-only');
    const userLimit = env('HOUSE_BOT_PRIVY_USER_LIMIT') ? Number(env('HOUSE_BOT_PRIVY_USER_LIMIT')) : null;
    const reservedSlots = Number(env('HOUSE_BOT_PRIVY_RESERVED_USER_SLOTS') || '10');
    if (userLimit !== null) registrationCapacity(userLimit, reservedSlots, 0);
    const limitArg = process.argv.indexOf('--limit');
    const limit = limitArg >= 0 ? Number(process.argv[limitArg + 1]) : registry.bots.length;
    if (!Number.isInteger(limit) || limit < 1 || limit > registry.bots.length) throw new Error('Invalid --limit');
    const planned = registry.bots.map((bot, index) => ({ ...bot, ...botIdentity(index), bio: 'Automated TICKR testnet participant.' }));
    if (!execute && !verify) {
      console.log(JSON.stringify({ wallets: limit, examples: planned.slice(0, 5).map(bot => ({ displayName: bot.displayName, username: bot.username })), createsUserRecords: registerUsers, createsSessions: false, movesFunds: false }));
      return;
    }
    const { PrivyClient } = await import('@privy-io/node');
    const { createClient } = await import('@supabase/supabase-js');
    for (const name of ['PRIVY_APP_ID', 'PRIVY_APP_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) if (!env(name)) throw new Error(`Missing ${name}`);
    const secretPath = resolve(root, 'house-bots-privy.env');
    if (!env('PRIVY_AUTHORIZATION_PRIVATE_KEY') && existsSync(secretPath)) process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY = parse(readFileSync(secretPath)).PRIVY_AUTHORIZATION_PRIVATE_KEY;
    if (execute && !env('PRIVY_AUTHORIZATION_PRIVATE_KEY')) throw new Error('Missing wallet authorization key');
    const privy = new PrivyClient({ appId: env('PRIVY_APP_ID'), appSecret: env('PRIVY_APP_SECRET'), maxRetries: 0 });
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    // One snapshot of names protects other users from username collisions.
    const { data: occupied, error: namesError } = await db.from('profiles').select('wallet_address,username').in('username', planned.map(bot => bot.username));
    if (namesError) throw new Error('Could not check profile username availability');
    const byName = new Map((occupied ?? []).map(row => [row.username, row.wallet_address.toLowerCase()]));
    for (const bot of planned) {
      if (byName.has(bot.username) && byName.get(bot.username) !== bot.address.toLowerCase()) throw new Error(`Username collision: ${bot.username}`);
    }
    // All calls are serial and separated by a second; no polling is added to runtime.
    let previousRequest = 0;
    const paced = async fn => {
      const gap = 1000 - (Date.now() - previousRequest);
      if (gap > 0) await new Promise(resolve => setTimeout(resolve, gap));
      previousRequest = Date.now();
      return fn();
    };
    const usersByWallet = new Map();
    let totalUsers = 0;
    if (registerUsers || verify) {
      let page = await paced(() => privy.users().list({ limit: 100 }));
      while (true) {
        totalUsers += page.data.length;
        for (const user of page.data) for (const account of user.linked_accounts) if (account.type === 'wallet' && account.address) usersByWallet.set(account.address.toLowerCase(), user);
        if (!page.hasNextPage()) break;
        page = await paced(() => page.getNextPage());
      }
    }
    const walletsById = new Map();
    let walletPage = await paced(() => privy.wallets().list({ limit: 100 }));
    while (true) {
      for (const wallet of walletPage.data) walletsById.set(wallet.id, wallet);
      if (!walletPage.hasNextPage()) break;
      walletPage = await paced(() => walletPage.getNextPage());
    }
    if (verify) {
      let registeredUsers = 0;
      for (const bot of planned) {
        const wallet = walletsById.get(bot.walletId);
        if (!wallet || wallet.address.toLowerCase() !== bot.address.toLowerCase() || wallet.display_name !== bot.displayName) throw new Error('Wallet name/address verification failed');
        if (env('PRIVY_AUTHORIZATION_ID') && wallet.owner_id !== env('PRIVY_AUTHORIZATION_ID')) throw new Error('Wallet owner verification failed');
        if (byName.get(bot.username) !== bot.address.toLowerCase()) throw new Error('App profile name verification failed');
        if (bot.privyUserId) {
          const user = usersByWallet.get(bot.address.toLowerCase());
          if (!user || user.id !== bot.privyUserId) throw new Error('Registered user verification failed');
          assertUserWallet(user, bot);
          registeredUsers++;
        }
      }
      const report = { wallets: planned.length, verifiedNames: planned.length, verifiedUserRecords: registeredUsers, pendingUserRegistrations: planned.length - registeredUsers, totalUsers, configuredUserLimit: userLimit, reservedUserSlots: reservedSlots, estimatedFreeSlots: userLimit === null ? null : Math.max(0, userLimit - totalUsers), sessionsCreatedByMigration: 0, checkedAt: new Date().toISOString() };
      mkdirSync(resolve(root, 'data'), { recursive: true });
      writeFileSync(resolve(root, 'data/house-bots-identities-report.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report));
      return;
    }
    // Backup only the registry, never secret material. Reruns retain successful steps.
    if (!existsSync(`${registryPath}.before-identities`)) writeFileSync(`${registryPath}.before-identities`, readFileSync(registryPath), { mode: 0o600, flag: 'wx' });
    for (let index = 0; index < limit; index++) {
      const bot = planned[index];
      // Verify address and owner before making any changes to the existing wallet.
      const wallet = walletsById.get(bot.walletId);
      if (!wallet) throw new Error('Registered wallet missing from Privy wallet list');
      if (wallet.address.toLowerCase() !== bot.address.toLowerCase()) throw new Error('Registry wallet address mismatch');
      if (env('PRIVY_AUTHORIZATION_ID') && wallet.owner_id !== env('PRIVY_AUTHORIZATION_ID')) throw new Error('Registry wallet owner mismatch');
      let user = usersByWallet.get(bot.address.toLowerCase());
      if (user) {
        assertUserWallet(user, bot);
        if (registry.bots[index].privyUserId && registry.bots[index].privyUserId !== user.id) throw new Error('Privy user ID mismatch');
        const metadata = metadataFor(bot);
        if (Object.entries(metadata).some(([key, value]) => user.custom_metadata?.[key] !== value)) {
          user = await paced(() => privy.users().setCustomMetadata(user.id, { custom_metadata: { ...user.custom_metadata, ...metadata } }));
        }
      } else if (registerUsers) {
        if (userLimit === null) throw new Error('Set HOUSE_BOT_PRIVY_USER_LIMIT before registering more users; ten slots must remain available');
        // Recount immediately before creating: other users may have signed up.
        totalUsers = 0;
        let currentPage = await paced(() => privy.users().list({ limit: 100 }));
        while (true) {
          totalUsers += currentPage.data.length;
          if (!currentPage.hasNextPage()) break;
          currentPage = await paced(() => currentPage.getNextPage());
        }
        if (registrationCapacity(userLimit, reservedSlots, totalUsers) === 0) {
          console.log(`Stopped to preserve ${reservedSlots} user slots; ${totalUsers} total users against configured ceiling ${userLimit}.`);
          break;
        }
        try {
          user = await paced(() => privy.users().create({ linked_accounts: [{ type: 'wallet', chain_type: 'ethereum', address: bot.address }], custom_metadata: metadataFor(bot) }));
          totalUsers++;
        } catch (error) {
          if (String(error?.message).includes('max_accounts_reached')) {
            console.log('Privy user limit reached; remaining registrations skipped.');
            break;
          }
          throw error;
        }
        assertUserWallet(user, bot);
        usersByWallet.set(bot.address.toLowerCase(), user);
      }
      // Persist immediately: after a crash, the user is recovered by wallet address.
      if (user) {
        registry.bots[index].privyUserId = user.id;
        await save();
      }
      if (wallet.display_name !== bot.displayName) {
        const updated = await paced(() => privy.wallets().update(bot.walletId, { display_name: bot.displayName, authorization_context: { authorization_private_keys: [env('PRIVY_AUTHORIZATION_PRIVATE_KEY')] } }));
        if (updated.address.toLowerCase() !== bot.address.toLowerCase() || updated.owner_id !== wallet.owner_id) throw new Error('Unexpected wallet control change');
      }
      if (byName.get(bot.username) !== bot.address.toLowerCase()) {
        const { data: profile, error: profileError } = await paced(() => db.from('profiles').update({ username: bot.username, bio: bot.bio, updated_at: new Date().toISOString() }).eq('wallet_address', bot.address.toLowerCase()).select('wallet_address,username').single());
        if (profileError || profile?.username !== bot.username) throw new Error('Profile rename failed');
      }
      Object.assign(registry.bots[index], bot, { privyUserId: user?.id ?? registry.bots[index].privyUserId });
      await save();
      console.log(`Updated ${index + 1}/${limit}: ${bot.displayName}; user ${registry.bots[index].privyUserId ? 'registered' : 'not registered'}, existing wallet retained.`);
    }
    console.log(JSON.stringify({ registeredUsers: registry.bots.filter(bot => bot.privyUserId).length, totalUsers, configuredUserLimit: userLimit, reservedUserSlots: reservedSlots, sessionsCreated: 0, fundsMoved: false }));
  } finally {
    if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // SDK request objects can include credentials; output only a bounded message.
    console.error(String(error?.shortMessage || error?.message || 'Identity migration failed').split('\n')[0].replace(/https?:\/\/\S+/g, '[endpoint]').slice(0, 300));
    process.exitCode = 1;
  });
}

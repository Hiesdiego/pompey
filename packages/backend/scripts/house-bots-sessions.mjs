import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertUserWallet } from './house-bots-identities.mjs';

export function sessionMatches(claims, bot, appId, nowSeconds = Date.now() / 1000) {
  return claims.app_id === appId && claims.user_id === bot.privyUserId &&
    typeof claims.session_id === 'string' && claims.session_id.length > 0 && claims.expiration > nowSeconds;
}

export function allowedOrigin(value, allowedDomains) {
  const origin = new URL(value).origin;
  if (!allowedDomains.some(value => { try { return new URL(value).origin === origin; } catch { return false; } })) throw new Error('Session origin must already be allowlisted in Privy');
  if (new URL(origin).protocol !== 'https:' && !/^http:\/\/localhost(?::\d+)?$/.test(origin)) throw new Error('Session origin must use HTTPS or localhost');
  return origin;
}

export function rateLimitDelay(retryAfter, now = Date.now()) {
  if (retryAfter && /^\d+$/.test(retryAfter)) return Math.max(1000, Number(retryAfter) * 1000);
  const until = retryAfter ? Date.parse(retryAfter) : NaN;
  return Number.isFinite(until) ? Math.max(1000, until - now) : 300000;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { config, parse } = await import('dotenv');
  config({ path: resolve(root, '.env'), quiet: true });
  const env = name => process.env[name]?.trim() ?? '';
  if ((env('TICKR_CHAIN_ENV') || 'testnet') !== 'testnet') throw new Error('Bot sessions are restricted to testnet');
  const registry = JSON.parse(readFileSync(resolve(root, 'house-bots-privy.json'), 'utf8'));
  if (registry.version !== 1 || !Array.isArray(registry.bots) || registry.bots.length > 150) throw new Error('Invalid bot registry');
  const active = Number(env('HOUSE_BOT_ACTIVE_COUNT') || registry.bots.length);
  if (!Number.isInteger(active) || active < 1 || active > registry.bots.length) throw new Error('Set an explicit valid HOUSE_BOT_ACTIVE_COUNT');
  const registered = registry.bots.slice(0, active).filter(bot => bot.privyUserId);
  const limitArg = process.argv.indexOf('--limit');
  const limit = limitArg < 0 ? registered.length : Number(process.argv[limitArg + 1]);
  if (!Number.isInteger(limit) || limit < 1 || limit > registered.length) throw new Error('Invalid session limit');
  const bots = registered.slice(0, limit);
  if (!process.argv.includes('--execute')) {
    console.log(JSON.stringify({ activeBots: active, registeredBots: registered.length, selected: bots.length, createsUsers: false, sendsTransactions: false, flow: 'SIWE login-only', addsRuntimePolling: false }));
    return;
  }
  const { PrivyClient } = await import('@privy-io/node');
  const { createSiweMessage } = await import('viem/siwe');
  const { getAddress, verifyMessage } = await import('viem');
  const secretPath = resolve(root, 'house-bots-privy.env');
  if (!env('PRIVY_AUTHORIZATION_PRIVATE_KEY') && existsSync(secretPath)) process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY = parse(readFileSync(secretPath)).PRIVY_AUTHORIZATION_PRIVATE_KEY;
  for (const name of ['PRIVY_APP_ID', 'PRIVY_APP_SECRET', 'PRIVY_AUTHORIZATION_PRIVATE_KEY', 'HOUSE_BOT_SESSION_ORIGIN']) if (!env(name)) throw new Error(`Missing ${name}`);
  const configuredOrigin = new URL(env('HOUSE_BOT_SESSION_ORIGIN')).origin;
  const requestGapMs = Number(env('HOUSE_BOT_SESSION_REQUEST_GAP_MS') || '5000');
  if (!Number.isInteger(requestGapMs) || requestGapMs < 1000) throw new Error('Session request gap must be at least 1000 milliseconds');
  const client = new PrivyClient({ appId: env('PRIVY_APP_ID'), appSecret: env('PRIVY_APP_SECRET'), maxRetries: 0 });
  const dataDir = resolve(root, 'data');
  mkdirSync(dataDir, { recursive: true });
  const path = resolve(dataDir, 'house-bots-sessions.json');
  let lock;
  try {
    lock = openSync(`${path}.lock`, 'wx', 0o600);
    const state = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { version: 1, appId: env('PRIVY_APP_ID'), sessions: {} };
    if (state.version !== 1 || state.appId !== env('PRIVY_APP_ID') || !state.sessions) throw new Error('Session store belongs to another app or is invalid');
    const save = async () => {
      writeFileSync(`${path}.tmp`, JSON.stringify(state), { mode: 0o600 });
      for (let attempt = 0; ; attempt++) {
        try { renameSync(`${path}.tmp`, path); return; }
        catch (error) {
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 9) throw error;
          await new Promise(resolve => setTimeout(resolve, Math.min(100 * (attempt + 1), 500)));
        }
      }
    };
    let authenticated = 0, reused = 0;
    const writeReport = status => {
      const recorded = bots.filter(bot => {
        const session = state.sessions[bot.walletId];
        return session?.userId === bot.privyUserId && session.origin === configuredOrigin && session.expiration > Date.now() / 1000;
      }).length;
      const report = { status, selected: bots.length, authenticated, reused, recordedUnexpiredSessions: recorded,
        remaining: bots.length - recorded, createsUsers: false, onchainTransactions: 0, automated: true,
        retryNotBefore: state.cooldownUntil ? new Date(state.cooldownUntil).toISOString() : null,
        checkedAt: new Date().toISOString(), dashboardAUConfirmed: false };
      writeFileSync(resolve(dataDir, 'house-bots-sessions-report.json'), JSON.stringify(report, null, 2));
      return report;
    };
    if (state.cooldownUntil > Date.now()) {
      console.log(JSON.stringify(writeReport('rate_limited')));
      throw new Error('Privy login cooldown is active; no new login requests sent');
    }
    delete state.cooldownUntil;
    let lastRequest = 0;
    const paced = async fn => {
      const gap = requestGapMs - (Date.now() - lastRequest);
      if (gap > 0) await new Promise(resolve => setTimeout(resolve, gap));
      lastRequest = Date.now();
      return fn();
    };
    const settings = await paced(() => client.apps().getSettings());
    if (!settings.wallet_auth) throw new Error('Enable wallet login in Privy before creating bot sessions');
    if (settings.captcha_enabled) throw new Error('CAPTCHA is enabled; use the supported interactive SDK login flow');
    const origin = allowedOrigin(env('HOUSE_BOT_SESSION_ORIGIN'), settings.allowed_domains);
    const usersById = new Map();
    let page = await paced(() => client.users().list({ limit: 100 }));
    while (true) {
      for (const user of page.data) usersById.set(user.id, user);
      if (!page.hasNextPage()) break;
      page = await paced(() => page.getNextPage());
    }
    const post = async (route, body) => {
      const response = await paced(() => fetch(`https://auth.privy.io/api/v1/${route}`, {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'Content-Type': 'application/json', 'privy-app-id': env('PRIVY_APP_ID'), Origin: origin },
        body: JSON.stringify(body),
      }));
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 429) {
          state.cooldownUntil = Date.now() + rateLimitDelay(response.headers.get('retry-after'));
          await save();
          console.log(JSON.stringify(writeReport('rate_limited')));
        }
        const code = typeof data.code === 'string' && /^[a-z_]{1,80}$/.test(data.code) ? data.code : 'authentication_failed';
        throw new Error(`Privy session request failed: HTTP ${response.status} (${code})`);
      }
      return data;
    };
    for (const bot of bots) {
      const user = usersById.get(bot.privyUserId);
      if (!user) throw new Error('A selected bot user was deleted; reconcile registration first');
      assertUserWallet(user, bot);
      const old = state.sessions[bot.walletId];
      if (old?.origin === origin && old.expiration > Date.now() / 1000 + 60) {
        const claims = await client.utils().auth().verifyAccessToken(old.accessToken);
        if (!sessionMatches(claims, bot, env('PRIVY_APP_ID'))) throw new Error('Stored session identity mismatch');
        reused++;
        continue;
      }
      const address = getAddress(bot.address);
      const challenge = await post('siwe/init', { address });
      if (getAddress(challenge.address) !== address || !challenge.nonce || !Number.isFinite(Date.parse(challenge.expires_at)) || Date.parse(challenge.expires_at) <= Date.now()) throw new Error('Invalid or expired Privy challenge');
      const message = createSiweMessage({ address, chainId: 84532, domain: new URL(origin).host, uri: origin,
        version: '1', nonce: challenge.nonce, issuedAt: new Date(),
        statement: 'Log in to TICKR as an automated testnet participant.', resources: ['https://privy.io'],
      });
      const signed = await paced(() => client.wallets().ethereum().signMessage(bot.walletId, { message,
        authorization_context: { authorization_private_keys: [env('PRIVY_AUTHORIZATION_PRIVATE_KEY')] },
      }));
      if (!await verifyMessage({ address, message, signature: signed.signature })) throw new Error('Bot wallet signature did not match');
      // Login-only prevents authentication from creating users or consuming reserved slots.
      const response = await post('siwe/authenticate', { message, signature: signed.signature, chainId: '84532', mode: 'no-signup' });
      const token = response.token ?? response.access_token;
      if (typeof token !== 'string') throw new Error('Privy did not issue a session token');
      const claims = await client.utils().auth().verifyAccessToken(token);
      if (!sessionMatches(claims, bot, env('PRIVY_APP_ID')) || response.user?.id && response.user.id !== bot.privyUserId) throw new Error('Issued session identity mismatch');
      state.sessions[bot.walletId] = { accessToken: token, userId: claims.user_id, sessionId: claims.session_id,
        issuedAt: claims.issued_at, expiration: claims.expiration, origin, automated: true };
      await save();
      authenticated++;
      writeReport('in_progress');
      if ((authenticated + reused) % 10 === 0 || bots.length === 1) console.log(`Verified ${authenticated + reused}/${bots.length} identified bot sessions.`);
    }
    console.log(JSON.stringify(writeReport('complete')));
  } finally { if (lock !== undefined) { closeSync(lock); unlinkSync(`${path}.lock`); } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // Never log auth responses, signatures, JWTs, or SDK request objects.
    const message = error?.status ? `Privy request failed with HTTP ${error.status}` : String(error?.message ?? 'Bot session setup failed');
    console.error(message.replace(/https?:\/\/\S+/g, '[endpoint]').replace(/eyJ[A-Za-z0-9_.-]+/g, '[token]').slice(0, 220));
    process.exitCode = 1;
  });
}

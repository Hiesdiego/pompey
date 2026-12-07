import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = parse(readFileSync(resolve(root, '.env')));
const registry = JSON.parse(readFileSync(resolve(root, 'house-bots-privy.json'), 'utf8'));
const state = JSON.parse(readFileSync(resolve(root, 'data/house-bots-state.json'), 'utf8'));
if (registry.version !== 1 || !Array.isArray(registry.bots) || state.version !== 2 || !Array.isArray(state.stakes)) throw new Error('Invalid registry or journal');
if (state.pending) throw new Error('Reconcile the pending transaction before exporting the hosted handoff');
const fleet = env.HOUSE_BOT_FLEET_ID || 'base-sepolia-house-bots';
const output = resolve(root, 'data');
mkdirSync(output, { recursive: true });
const lines = ['# PRIVATE: import into the existing Render backend; never commit this file.'];
for (const key of ['PRIVY_APP_ID', 'PRIVY_APP_SECRET', 'PRIVY_AUTHORIZATION_PRIVATE_KEY']) {
  const value = env[key];
  if (!value || /[\r\n]/.test(value)) throw new Error(`Missing or invalid ${key}`);
  lines.push(`${key}=${value}`);
}
for (const [key, value] of Object.entries(env)) {
  if (key.startsWith('HOUSE_BOT') && !['HOUSE_BOTS_ENABLED', 'HOUSE_BOT_WALLETS_JSON', 'HOUSE_BOT_STATE_PATH', 'HOUSE_BOT_STATE_STORAGE', 'HOUSE_BOT_DATA_API_URL'].includes(key)) lines.push(`${key}=${value}`);
}
lines.push('# Enable only after new code and seeded SQL are verified.', 'HOUSE_BOTS_ENABLED=false', 'HOUSE_BOT_STATE_STORAGE=supabase', `HOUSE_BOT_FLEET_ID=${fleet}`, 'HOUSE_BOT_STATE_PATH=', `HOUSE_BOT_WALLETS_JSON=${JSON.stringify(registry.bots)}`);
const quoted = value => `'${value.replaceAll("'", "''")}'`;
const migration = readFileSync(resolve(root, 'sql/house-bots-runtime.sql'), 'utf8');
const seed = `\ninsert into public.house_bot_runtime(fleet,state) values (${quoted(fleet)},${quoted(JSON.stringify(state))}::jsonb) on conflict (fleet) do nothing;\n`;
writeFileSync(resolve(output, 'house-bots-render.env'), lines.join('\n') + '\n', { mode: 0o600 });
writeFileSync(resolve(output, 'house-bots-hosted-handoff.sql'), migration + seed, { mode: 0o600 });
console.log(JSON.stringify({ wallets: registry.bots.length, activeBots: Number(env.HOUSE_BOT_ACTIVE_COUNT || registry.bots.length), stakeEntries: state.stakes.length, creationEntries: state.creations.length, files: ['data/house-bots-render.env', 'data/house-bots-hosted-handoff.sql'], warning: 'Local worker must stay stopped. Apply SQL, import Render environment, then deploy. Import preserves any existing hosted journal.' }));

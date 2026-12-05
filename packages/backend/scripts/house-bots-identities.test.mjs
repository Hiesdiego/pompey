import assert from 'node:assert/strict';
import { test } from 'node:test';
import { botIdentity, metadataFor, assertUserWallet, registrationCapacity } from './house-bots-identities.mjs';

test('150 deterministic names are unique and valid app usernames', () => {
  const names = Array.from({ length: 150 }, (_, index) => botIdentity(index));
  assert.equal(new Set(names.map(name => name.username)).size, 150);
  assert.ok(names.every(name => /^[a-z0-9_]{3,20}$/.test(name.username)));
  assert.deepEqual(botIdentity(14), botIdentity(14));
  assert.throws(() => botIdentity(150));
});

test('registration metadata identifies automation without fabricated activity', () => {
  const metadata = metadataFor({ ...botIdentity(0), walletId: 'wallet-id' });
  assert.equal(metadata.automated, true);
  assert.equal(metadata.account_type, 'house_bot');
  assert.equal(metadata.wallet_id, 'wallet-id');
  assert.equal('last_active_at' in metadata, false);
});

test('existing human records and mismatched wallets cannot be overwritten', () => {
  const bot = { address: '0xabc', walletId: 'wallet-id' };
  const user = { linked_accounts: [{ type: 'wallet', address: '0xAbC' }], custom_metadata: { account_type: 'house_bot', wallet_id: 'wallet-id' } };
  assert.doesNotThrow(() => assertUserWallet(user, bot));
  assert.throws(() => assertUserWallet({ ...user, custom_metadata: {} }, bot));
  assert.throws(() => assertUserWallet(user, { ...bot, address: '0xdef' }));
  assert.throws(() => assertUserWallet(user, { ...bot, walletId: 'other-wallet' }));
});

test('registration stops before the ten slots reserved for other users', () => {
  assert.equal(registrationCapacity(150, 10, 122), 18);
  assert.equal(registrationCapacity(150, 10, 140), 0);
  assert.equal(registrationCapacity(150, 10, 151), 0);
  assert.equal(registrationCapacity(150, 12, 137), 1);
  assert.throws(() => registrationCapacity(null, 10, 122));
  assert.throws(() => registrationCapacity(150, 9, 122));
});

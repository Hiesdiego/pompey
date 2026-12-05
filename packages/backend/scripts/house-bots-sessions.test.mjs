import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionMatches, allowedOrigin, rateLimitDelay } from './house-bots-sessions.mjs';

test('sessions must be valid for the exact bot, app and a live session', () => {
  const bot = { privyUserId: 'bot-user' };
  const claims = { app_id: 'app', user_id: 'bot-user', session_id: 'session', expiration: 200 };
  assert.equal(sessionMatches(claims, bot, 'app', 100), true);
  assert.equal(sessionMatches(claims, bot, 'other-app', 100), false);
  assert.equal(sessionMatches({ ...claims, user_id: 'human-user' }, bot, 'app', 100), false);
  assert.equal(sessionMatches({ ...claims, session_id: '' }, bot, 'app', 100), false);
  assert.equal(sessionMatches(claims, bot, 'app', 201), false);
});

test('sign-in cannot use an unapproved origin or a lookalike domain', () => {
  const domains = ['https://tickrbase.top', 'http://localhost:3000'];
  assert.equal(allowedOrigin('https://tickrbase.top', domains), 'https://tickrbase.top');
  assert.equal(allowedOrigin('http://localhost:3000', domains), 'http://localhost:3000');
  assert.throws(() => allowedOrigin('https://tickrbase.top.attacker.example', domains));
  assert.throws(() => allowedOrigin('http://tickrbase.top', ['http://tickrbase.top']));
});

test('HTTP 429 respects Retry-After and uses a five-minute fallback cooldown', () => {
  assert.equal(rateLimitDelay('120', 0), 120000);
  assert.equal(rateLimitDelay('Thu, 01 Jan 1970 00:02:00 GMT', 0), 120000);
  assert.equal(rateLimitDelay(null, 0), 300000);
  assert.equal(rateLimitDelay('invalid', 0), 300000);
  assert.equal(rateLimitDelay('0', 0), 1000);
});

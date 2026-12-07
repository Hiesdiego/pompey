# Meme Cup v2 rollout

The existing factory source and deploy script already use an owner-controlled UUPS
proxy. Verify the deployed address before upgrading; do not replace the address
or initialize the existing proxy again.

## Rules

Existing cups are pinned to `rules_version = 1`, including their future rounds
and their one legacy replay. Their existing 24-hour matches, one-hour staking
lead, stakes, settlement, refunds and claims remain supported.

New cups are pinned to version 2 at the draw. Each round has fixed UTC times:

| Stage | UTC on the round's day |
| --- | --- |
| Pairing registered and staking opens | As soon as both participants are known |
| Main match | 04:00–16:00, 12 hours |
| Optional single replay | 18:00–23:00, 5 hours |
| Round deadline | Following 00:00 |

The main match requires at least three hours of staking; the replay requires
one hour. The backend leaves a further two minutes for transaction inclusion.
A replay that cannot meet its staking lead is skipped. A second void, or no
valid result by the round deadline, advances the original higher seed without
a match rating change. A valid on-chain result takes precedence. An unresolved
staking market must be confirmed voided before administrative advancement;
stakes remain refundable via `claim`. A late callback cannot reverse advancement.

The 30% breaker, fees, seed amount and exact-performance-tie rules are unchanged.
Five rounds fit Monday–Friday; smaller fields take fewer days. Backend/chain
outages can delay execution, but never extend the scheduled match window or
authorize advancement while a market is still open.

## Deployment order

1. Run the focused backend and Solidity tests, including the upgrade test against
   the frozen v1 implementation. Type-check the backend and frontend.
2. Apply `packages/backend/sql/arena-cup-v2.sql` in Supabase. It defaults every
   existing cup to v1 and prevents changing the rules version after creation.
3. Deploy the backend and frontend with `ARENA_CUP_V2_FROM_WEEK` unset. Keep one
   active keeper process for the factory. No v2 cup is seeded until explicitly enabled.
4. Run the read-only upgrade preflight, using the existing proxy address:

   ```powershell
   $env:ARENA_CLASH_FACTORY_ADDRESS = '0x9aad32a641c96b745f12374e2e8db0cbd61b53a5'
   # From packages/contracts; uses Base Sepolia unless ARENA_UPGRADE_NETWORK=base.
   node node_modules/hardhat/dist/src/cli.js run scripts/MemeClashFactoryUpgrade.ts --network baseSepolia
   ```

5. Once tests and the preflight pass, briefly pause backend writes, then run the
   same command with `ARENA_UPGRADE_EXECUTE` set to the exact existing proxy address.
   This deploys one new implementation and calls `upgradeToAndCall` with empty
   data. It verifies every pre-existing market's identity, schedule and settlement
   data before/after. Resume the legacy keeper after verification. Do not silently
   retry an upgrade whose post-check fails; inspect chain state first.
6. Set `ARENA_CUP_V2_FROM_WEEK=2026-12-14` in the backend deployment environment
   before that Monday's draw. This is the next Monday after this change was
   prepared on December 7, 2026. If deployment happens later, choose a future
   Monday. Leave any cup already drawn on its stored version. Restart the backend.
7. Check `/api/arena/cups/current`: the new cup should report `rulesVersion: 2`.
   Check a registered clash's kickoff and duration, staking, replay linkage,
   and deadline handling. The active legacy cup's stored version remains 1.

There is no factory-address migration when the live address is verified to be
the expected proxy. If preflight detects a direct deployment, stop: servicing
two factories requires a separate migration and address-qualified IDs.

## Recovery

Keep v2 activation unset if the factory is not upgraded; the capability check
also refuses to seed v2 against an old implementation. Do not downgrade the
backend after a v2 cup exists. Disabling activation affects future draws only.
Registered pairings and their attempts are persisted, scheduled creation is
idempotent on-chain, and keeper passes resume incomplete registration and
advancement after a restart. Original and replay markets keep their bracket
links. If a chain void fails, retry settlement/voiding rather than advancing
without confirmed refund eligibility.

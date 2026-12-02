-- Apply before enabling the cross-league performance indexer.
create table if not exists public.performance_stakes (
  chain_id bigint not null, contract_address text not null, tx_hash text not null, log_index integer not null,
  league text not null check(league in ('crypto','stocks','memes')), kind text not null,
  season_id text not null, market_id text not null, wallet text not null, outcome integer not null,
  amount_tick text not null, created_at timestamptz not null,
  primary key(chain_id,tx_hash,log_index)
);
create index if not exists performance_stakes_wallet on public.performance_stakes(chain_id,wallet,created_at);
create table if not exists public.performance_results (
  chain_id bigint not null, contract_address text not null, season_id text not null, market_id text not null,
  state text not null check(state in ('resolved','voided')), winner_bitmap text not null,
  payout_per_share text, gross_pool text not null, winning_total text not null,
  resolved_at timestamptz not null,
  primary key(chain_id,contract_address,season_id,market_id)
);
create table if not exists public.performance_claims (
  chain_id bigint not null, contract_address text not null, season_id text not null, market_id text not null,
  wallet text not null, payout_tick text not null, claimed_at timestamptz not null,
  primary key(chain_id,contract_address,season_id,market_id,wallet)
);
create table if not exists public.performance_watermarks (
  chain_id bigint not null, contract_address text not null, last_block numeric(78,0) not null,
  target_block numeric(78,0) not null, updated_at timestamptz not null default now(),
  primary key(chain_id,contract_address)
);
alter table public.performance_stakes enable row level security;
alter table public.performance_results enable row level security;
alter table public.performance_claims enable row level security;
alter table public.performance_watermarks enable row level security;
revoke all on public.performance_stakes,public.performance_results,public.performance_claims,public.performance_watermarks from anon,authenticated;

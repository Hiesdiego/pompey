-- Apply with the backend service role before enabling league commentary.
create table if not exists league_commentary_rounds (
  scope text not null,
  round integer not null,
  slots jsonb not null,
  revision integer not null default 0,
  primary key (scope, round)
);
alter table league_commentary_rounds enable row level security;

create table if not exists league_commentary_lines (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  fixture_id text not null,
  voice text not null check (voice in ('professional', 'witty', 'analytics')),
  kind text not null check (kind in ('kickoff', 'score', 'interval', 'full_time')),
  line text not null check (char_length(line) <= 280),
  event_id text not null unique,
  tokens_used integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists league_commentary_lines_fixture_idx on league_commentary_lines(scope, fixture_id, created_at);
alter table league_commentary_lines enable row level security;

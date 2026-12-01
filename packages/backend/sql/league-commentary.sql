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
  kind text not null check (kind in ('kickoff', 'score', 'interval', 'full_time', 'post_match')),
  line text not null check (char_length(line) <= 280),
  event_id text not null unique,
  tokens_used integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists league_commentary_lines_fixture_idx on league_commentary_lines(scope, fixture_id, created_at);
alter table league_commentary_lines enable row level security;

-- Re-run this migration on existing deployments for the richer commentary booth.
-- Legacy lines retain null metadata and continue to render in the feed.
alter table league_commentary_lines add column if not exists minute integer;
alter table league_commentary_lines add column if not exists event text;
alter table league_commentary_lines add column if not exists facts jsonb;
alter table league_commentary_lines add column if not exists generation_source text;
alter table league_commentary_lines add column if not exists rejection_reason text;

create table if not exists league_commentary_observations (
  scope text not null,
  fixture_id text not null,
  minute integer not null check (minute >= 0),
  score_a integer not null check (score_a >= 0),
  score_b integer not null check (score_b >= 0),
  bps_a integer,
  bps_b integer,
  primary key (scope, fixture_id, minute)
);
alter table league_commentary_observations enable row level security;

-- Separate full-time calls from the verdict and closing discussions.
-- The facts JSON stores phase, topic, emotion and the producer's turn facts.
-- The conversational booth upgrade needs no additional columns.
alter table league_commentary_lines drop constraint if exists league_commentary_lines_kind_check;
alter table league_commentary_lines add constraint league_commentary_lines_kind_check
  check (kind in ('kickoff', 'score', 'interval', 'full_time', 'post_match'));

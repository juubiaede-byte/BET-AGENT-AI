-- Immutable snapshots of public prediction pages collected under the user's stated authorization.
-- Apply this migration in the Supabase SQL Editor before enabling the collector.
create table if not exists public.web_prediction_snapshots (
  id uuid primary key default gen_random_uuid(),
  source_name text not null,
  page_url text not null,
  final_url text,
  observed_at timestamptz not null default now(),
  http_status integer,
  content_hash text not null,
  extraction_status text not null,
  visible_record_count integer not null default 0 check (visible_record_count >= 0),
  records jsonb not null default '[]'::jsonb,
  parser_version text not null,
  error_message text,
  created_at timestamptz not null default now(),
  unique (source_name, page_url, content_hash)
);

create index if not exists web_prediction_snapshots_source_observed_idx
  on public.web_prediction_snapshots (source_name, observed_at desc);

create index if not exists web_prediction_snapshots_status_idx
  on public.web_prediction_snapshots (extraction_status, observed_at desc);

alter table public.web_prediction_snapshots enable row level security;

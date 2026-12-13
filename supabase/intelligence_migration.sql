create extension if not exists pgcrypto;
create table if not exists public.intelligence_sources (
 id uuid primary key default gen_random_uuid(), name text not null unique,
 source_type text not null default 'tipster', homepage_url text,
 access_mode text not null default 'authorized_feed',
 status text not null default 'pending_review', notes text,
 created_at timestamptz not null default now()
);
create table if not exists public.external_predictions (
 id uuid primary key default gen_random_uuid(),
 source_id uuid not null references public.intelligence_sources(id),
 source_name text not null, source_item_id text not null,
 sport text not null default 'football', competition text,
 event_name text not null, event_start timestamptz not null,
 market text not null, selection text not null,
 odds numeric(12,4), probability numeric(5,2), analysis text,
 published_at timestamptz not null, source_url text, raw_hash text not null,
 status text not null default 'pending' check(status in ('pending','won','lost','void')),
 settled_at timestamptz, result_source text, created_at timestamptz not null default now(),
 unique(source_id,source_item_id)
);
create index if not exists external_predictions_event_idx on public.external_predictions(event_name,event_start);
create index if not exists external_predictions_source_idx on public.external_predictions(source_id,published_at desc);
create index if not exists external_predictions_status_idx on public.external_predictions(status);
create table if not exists public.public_coupons (
 id uuid primary key default gen_random_uuid(), source_id uuid not null references public.intelligence_sources(id),
 source_item_id text not null, title text not null, sport text not null default 'football',
 published_at timestamptz not null, source_url text, combined_odds numeric(14,4),
 status text not null default 'pending', raw_hash text not null, created_at timestamptz not null default now(),
 unique(source_id,source_item_id)
);
create table if not exists public.coupon_selections (
 id uuid primary key default gen_random_uuid(), coupon_id uuid not null references public.public_coupons(id) on delete cascade,
 position integer not null, event_name text not null, market text not null, selection text not null,
 odds numeric(12,4), unique(coupon_id,position)
);
create table if not exists public.community_polls (
 id uuid primary key default gen_random_uuid(), source_id uuid not null references public.intelligence_sources(id),
 source_item_id text not null, event_name text not null, question text not null,
 observed_at timestamptz not null, source_url text, total_votes bigint, raw_hash text not null,
 created_at timestamptz not null default now(), unique(source_id,source_item_id)
);
create table if not exists public.community_poll_options (
 id uuid primary key default gen_random_uuid(), poll_id uuid not null references public.community_polls(id) on delete cascade,
 label text not null, votes bigint, percentage numeric(5,2), created_at timestamptz not null default now()
);
alter table public.intelligence_sources enable row level security;
alter table public.external_predictions enable row level security;
alter table public.public_coupons enable row level security;
alter table public.coupon_selections enable row level security;
alter table public.community_polls enable row level security;
alter table public.community_poll_options enable row level security;

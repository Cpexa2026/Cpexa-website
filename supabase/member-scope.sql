-- Member profile, saved conversations, study-archive status, and page counts.
-- Run this in the Supabase SQL editor for the project the live site uses.
-- The service role is the only reader and writer. Anonymous and signed-in
-- members cannot query these tables directly.

create table if not exists public.member_preferences (
  email text primary key,
  display_name text not null default '',
  save_history boolean not null default false,
  study_opt_in boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.member_threads (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  title text not null,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.member_archives (
  reference text primary key,
  email text not null default '',
  thread_id uuid,
  status text not null default 'waiting',
  archived_at timestamptz
);

alter table public.member_archives add column if not exists thread_id uuid;
create unique index if not exists member_archives_thread_id on public.member_archives (thread_id);

create table if not exists public.page_views (
  path text not null,
  day date not null,
  views integer not null default 0,
  primary key (path, day)
);

alter table public.member_preferences enable row level security;
alter table public.member_threads enable row level security;
alter table public.member_archives enable row level security;
alter table public.page_views enable row level security;

revoke all on table public.member_preferences from anon, authenticated;
revoke all on table public.member_threads from anon, authenticated;
revoke all on table public.member_archives from anon, authenticated;
revoke all on table public.page_views from anon, authenticated;

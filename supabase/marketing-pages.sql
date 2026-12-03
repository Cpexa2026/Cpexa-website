-- Marketing pages for /admin/pages.
-- Draft columns and published columns are separate. Saving a draft does not
-- change the live page. Run this in the Supabase SQL editor for the project
-- that should store these pages. The service role used by the site server is
-- the only writer. Anonymous and signed-in members can read published columns
-- on published rows, and cannot select draft columns.

create table if not exists public.marketing_pages (
  id uuid primary key default gen_random_uuid(),
  draft_title text not null,
  draft_slug text not null,
  draft_seo_title text not null default '',
  draft_seo_description text not null default '',
  draft_content jsonb not null,
  draft_revision integer not null default 1,
  published_title text,
  published_slug text,
  published_seo_title text,
  published_seo_description text,
  published_content jsonb,
  published_at timestamptz,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  constraint marketing_pages_draft_slug_key unique (draft_slug)
);

create unique index if not exists marketing_pages_published_slug_key
  on public.marketing_pages (published_slug)
  where published_slug is not null;

alter table public.marketing_pages enable row level security;

revoke all on table public.marketing_pages from anon, authenticated;

grant select (
  published_slug,
  published_title,
  published_seo_title,
  published_seo_description,
  published_content,
  published_at
) on public.marketing_pages to anon, authenticated;

drop policy if exists marketing_pages_public_read on public.marketing_pages;
create policy marketing_pages_public_read
  on public.marketing_pages
  for select
  to anon, authenticated
  using (published_content is not null and published_slug is not null);

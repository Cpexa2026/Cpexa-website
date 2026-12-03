create table if not exists public.staff_workspace (
  kind text not null,
  id text not null,
  title text not null default '',
  body text not null default '',
  status text not null default 'draft',
  extra text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);

alter table public.staff_workspace enable row level security;

insert into storage.buckets (id, name, public)
values ('site-media', 'site-media', true)
on conflict (id) do nothing;

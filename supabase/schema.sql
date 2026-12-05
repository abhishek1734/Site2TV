-- Run this once in your Supabase Dashboard -> SQL Editor

-- 1. Table storing each user's generated Android TV APKs
create table if not exists public.apk_builds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id text not null,
  app_name text not null,
  url text not null,
  filename text not null,
  size_bytes bigint not null default 0,
  storage_path text not null,
  enable_mouse_cursor boolean not null default true,
  desktop_mode boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, run_id)
);

create index if not exists idx_apk_builds_user_created
  on public.apk_builds (user_id, created_at desc);

alter table public.apk_builds enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, delete on table public.apk_builds to authenticated;
grant all on table public.apk_builds to service_role;

-- Users can view, insert, and delete only their own build history
drop policy if exists "Users can view own apk builds" on public.apk_builds;
create policy "Users can view own apk builds"
  on public.apk_builds
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own apk builds" on public.apk_builds;
create policy "Users can insert own apk builds"
  on public.apk_builds
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own apk builds" on public.apk_builds;
create policy "Users can delete own apk builds"
  on public.apk_builds
  for delete
  using (auth.uid() = user_id);

-- 2. Private storage bucket for permanent APK downloads
insert into storage.buckets (id, name, public)
values ('apks', 'apks', false)
on conflict (id) do nothing;

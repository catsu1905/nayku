-- 010: remote lock switch ("app gate"). One row per update channel.
-- The app compares its own build number with min_build; when it is lower, the app shows a full-screen lock
-- with the message and a download button. Edit the rows in the Supabase dashboard (Table editor → app_gate).
-- min_build = 0 means "nobody is locked". Vietnamese messages (message_vi) are set in the dashboard, not here.
create table if not exists public.app_gate (
  channel text primary key,
  min_build integer not null default 0,
  message_en text,
  message_vi text,
  download_url text,
  updated_at timestamptz not null default now()
);

alter table public.app_gate enable row level security;
drop policy if exists "gate: anyone can read" on public.app_gate;
create policy "gate: anyone can read" on public.app_gate for select to anon, authenticated using (true);

-- Read only for the app: no insert, update or delete for anon or signed-in users
revoke all on public.app_gate from anon, authenticated;
grant select on public.app_gate to anon, authenticated;

insert into public.app_gate (channel, min_build, message_en, download_url) values
  ('beta', 0, 'This beta build has ended. Install the latest version to keep listening.', 'https://github.com/henrywizzrd/zyx/releases/tag/beta-latest'),
  ('production', 0, 'This version is no longer supported. Install the latest version to keep listening.', 'https://github.com/henrywizzrd/zyx/releases')
on conflict (channel) do nothing;

-- Players that phones asked for but the player-cache branch did not have (404), so CI can pre-analyse them.
-- Phones never write here; only refresh_player_wanted() (run by pg_cron) fills it from device_logs.
create table if not exists public.player_wanted (
  player_id text primary key check (player_id ~ '^[0-9a-f]{8}$'),
  devices   integer not null default 0,
  last_seen timestamptz not null default now()
);

alter table public.player_wanted enable row level security;
drop policy if exists player_wanted_read on public.player_wanted;
create policy player_wanted_read on public.player_wanted for select to anon, authenticated using (true);
revoke all on public.player_wanted from anon, authenticated;
grant select on public.player_wanted to anon, authenticated;

create or replace function public.refresh_player_wanted()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.player_wanted where true;
  insert into public.player_wanted (player_id, devices, last_seen)
  select m[1], count(distinct l.device_id)::int, now()
  from public.device_logs l,
       regexp_matches(l.content, 'ready-made player "([0-9a-f]{8})" on the server \(404\)', 'g') as m
  where l.uploaded_at > now() - interval '3 days'
  group by m[1]
  order by 2 desc
  limit 30;
end;
$$;

revoke execute on function public.refresh_player_wanted() from public, anon, authenticated;

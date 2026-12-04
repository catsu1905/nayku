-- Music rooms (04/12). A host plays the room's playlists; listeners' phones follow the host's song and position
-- (each phone plays from YouTube itself, nothing is streamed through the server).
--
-- Realtime budget (free plan: 200 connections, 100 messages/s, 2M messages/month): the app only listens to
-- INSERT of room_messages and UPDATE of its own rooms row (song changes, play/pause, listener count; the member list
-- is fetched again when the count changes). room_members is not in the publication: DELETE events cannot be filtered
-- by room, every subscriber would get every room's leaves. Heartbeats only touch room_members.seen_at.
-- Reactions go over a broadcast channel, throttled in the app.
--
-- Every write goes through the functions below (security definer); the tables only allow select.

-- 1) Tables -----------------------------------------------------------------------------------------------------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[0-9]{4}$'),
  name text not null check (char_length(name) between 1 and 40),
  privacy text not null check (privacy in ('public', 'private')),
  host_id uuid not null references public.profiles (id) on delete cascade,
  host_name text not null,
  host_avatar text,
  playlists jsonb not null default '[]'::jsonb, -- [{source,id,title,thumb,count}], no tracks
  now_playing jsonb, -- {track, positionMs, at (server epoch ms), paused, playlistId}
  listener_count int not null default 1,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
-- a code belongs to one live room at a time; codes of ended rooms are free again
create unique index rooms_live_code on public.rooms (code) where ended_at is null;
-- one live room per host
create unique index rooms_live_host on public.rooms (host_id) where ended_at is null;
create index rooms_public_live on public.rooms (listener_count desc) where ended_at is null and privacy = 'public';

create table public.room_tracks (
  room_id uuid not null references public.rooms (id) on delete cascade,
  playlist_id text not null,
  sort int not null,
  tracks jsonb not null check (jsonb_typeof(tracks) = 'array' and jsonb_array_length(tracks) <= 500),
  primary key (room_id, playlist_id)
);

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  avatar text,
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_members_seen on public.room_members (seen_at);

create table public.room_messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  avatar text,
  kind text not null check (kind in ('text', 'join', 'leave', 'nowPlaying')),
  body text not null default '' check (char_length(body) <= 300),
  created_at timestamptz not null default now()
);
create index room_messages_room on public.room_messages (room_id, id desc);
create index room_messages_user on public.room_messages (user_id, created_at desc);

-- wrong codes typed by a user, for the "5 wrong codes a minute" limit
create table public.room_code_attempts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now()
);
create index room_code_attempts_user on public.room_code_attempts (user_id, at desc);

-- 2) Who may read what --------------------------------------------------------------------------------------------
create or replace function public.is_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.room_members where room_id = p_room and user_id = auth.uid());
$$;

alter table public.rooms enable row level security;
alter table public.room_tracks enable row level security;
alter table public.room_members enable row level security;
alter table public.room_messages enable row level security;
alter table public.room_code_attempts enable row level security;

create policy "rooms: public live rooms, or rooms I am in" on public.rooms for select to authenticated
  using ((privacy = 'public' and ended_at is null) or host_id = auth.uid() or public.is_room_member(id));
create policy "room tracks: members" on public.room_tracks for select to authenticated using (public.is_room_member(room_id));
create policy "room members: members" on public.room_members for select to authenticated using (public.is_room_member(room_id));
create policy "room messages: members" on public.room_messages for select to authenticated using (public.is_room_member(room_id));
-- room_code_attempts: no policy, nobody reads it from the app

revoke all on public.rooms, public.room_tracks, public.room_members, public.room_messages, public.room_code_attempts from anon, authenticated;
grant select on public.rooms, public.room_tracks, public.room_members, public.room_messages to authenticated;

-- 3) Helpers ------------------------------------------------------------------------------------------------------
create or replace function public.room_me()
returns table (uid uuid, name text, avatar text) language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.display_name, ''), p.username, 'ZYX'), p.avatar_url
  from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.room_epoch_ms() returns bigint language sql volatile set search_path = public as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

-- the room as the app sees it: row + server clock (the app works out its clock offset from it)
create or replace function public.room_json(p_room uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(r) || jsonb_build_object('server_now', public.room_epoch_ms()) from public.rooms r where r.id = p_room;
$$;

create or replace function public.room_recount(p_room uuid) returns void language sql security definer set search_path = public as $$
  update public.rooms set listener_count = (select count(*) from public.room_members where room_id = p_room)
  where id = p_room and listener_count is distinct from (select count(*) from public.room_members where room_id = p_room);
$$;

-- 4) What the app calls --------------------------------------------------------------------------------------------
-- A 4-digit code no live room uses (shown in the create popup; create_room picks another if it got taken meanwhile)
create or replace function public.free_room_code()
returns text language plpgsql volatile security definer set search_path = public as $$
declare c text; i int := 0;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  loop
    c := lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.rooms where code = c and ended_at is null);
    i := i + 1;
    if i > 200 then raise exception 'no_free_code'; end if;
  end loop;
  return c;
end $$;

-- p_playlists: [{source,id,title,thumb,count,tracks:[...]}], at most 10, at most 500 songs each
create or replace function public.create_room(p_code text, p_name text, p_privacy text, p_playlists jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me record; r public.rooms; c text := p_code; pl jsonb; n int := 0; meta jsonb := '[]'::jsonb;
begin
  select * into me from public.room_me();
  if me.uid is null then raise exception 'not_signed_in'; end if;
  if jsonb_typeof(p_playlists) <> 'array' or jsonb_array_length(p_playlists) not between 1 and 10 then raise exception 'bad_playlists'; end if;
  if pg_column_size(p_playlists) > 2000000 then raise exception 'too_big'; end if;
  -- one live room per host: creating a new one ends the old one
  update public.rooms set ended_at = now() where host_id = me.uid and ended_at is null;
  delete from public.room_tracks t using public.rooms r2 where t.room_id = r2.id and r2.host_id = me.uid and r2.ended_at is not null;
  if c is null or c !~ '^[0-9]{4}$' or exists (select 1 from public.rooms where code = c and ended_at is null) then
    c := public.free_room_code();
  end if;
  for pl in select * from jsonb_array_elements(p_playlists) loop
    meta := meta || jsonb_build_array(jsonb_build_object(
      'source', coalesce(pl->>'source', 'local'), 'id', pl->>'id', 'title', left(coalesce(pl->>'title', ''), 100),
      'thumb', pl->>'thumb', 'count', least(jsonb_array_length(coalesce(pl->'tracks', '[]'::jsonb)), 500)));
  end loop;
  insert into public.rooms (code, name, privacy, host_id, host_name, host_avatar, playlists)
  values (c, left(btrim(coalesce(nullif(btrim(p_name), ''), me.name)), 40), case when p_privacy = 'private' then 'private' else 'public' end,
          me.uid, me.name, me.avatar, meta)
  returning * into r;
  for pl in select * from jsonb_array_elements(p_playlists) loop
    insert into public.room_tracks (room_id, playlist_id, sort, tracks)
    values (r.id, pl->>'id', n,
            coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(coalesce(pl->'tracks', '[]'::jsonb)) e limit 500) s), '[]'::jsonb))
    on conflict (room_id, playlist_id) do nothing;
    n := n + 1;
  end loop;
  insert into public.room_members (room_id, user_id, name, avatar, is_host) values (r.id, me.uid, me.name, me.avatar, true);
  return public.room_json(r.id);
end $$;

-- Join with a code. Returns the room, or {"error": ...}: not_signed_in, too_many_attempts (5 wrong codes in a
-- minute), not_found, full (50 people). Errors are returned, not raised: raising would roll back the wrong-code record.
create or replace function public.join_room(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me record; r public.rooms;
begin
  select * into me from public.room_me();
  if me.uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if (select count(*) from public.room_code_attempts where user_id = me.uid and at > now() - interval '1 minute') >= 5 then
    return jsonb_build_object('error', 'too_many_attempts');
  end if;
  select * into r from public.rooms where code = p_code and ended_at is null;
  if r.id is null then
    insert into public.room_code_attempts (user_id) values (me.uid);
    return jsonb_build_object('error', 'not_found');
  end if;
  if not exists (select 1 from public.room_members where room_id = r.id and user_id = me.uid) then
    if (select count(*) from public.room_members where room_id = r.id) >= 50 then return jsonb_build_object('error', 'full'); end if;
    insert into public.room_members (room_id, user_id, name, avatar, is_host) values (r.id, me.uid, me.name, me.avatar, me.uid = r.host_id);
    insert into public.room_messages (room_id, user_id, name, avatar, kind) values (r.id, me.uid, me.name, me.avatar, 'join');
    perform public.room_recount(r.id);
  else
    update public.room_members set seen_at = now() where room_id = r.id and user_id = me.uid;
  end if;
  return public.room_json(r.id);
end $$;

-- Back into a room I am already in (reopening the app after a crash): the room as it is now, or null
create or replace function public.rejoin_room(p_room uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  update public.room_members set seen_at = now() where room_id = p_room and user_id = auth.uid();
  if not found then return null; end if;
  return public.room_json(p_room);
end $$;

-- Leaving. The host leaving the page does not end the room: it ends when the host ends the live, or 15 minutes
-- after the host's phone was last seen (see the cleanup job)
create or replace function public.leave_room(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare me record; host boolean;
begin
  select * into me from public.room_me();
  if me.uid is null then return; end if;
  select is_host into host from public.room_members where room_id = p_room and user_id = me.uid;
  if host is null or host then return; end if;
  delete from public.room_members where room_id = p_room and user_id = me.uid;
  if exists (select 1 from public.rooms where id = p_room and ended_at is null) then
    insert into public.room_messages (room_id, user_id, name, avatar, kind) values (p_room, me.uid, me.name, me.avatar, 'leave');
    perform public.room_recount(p_room);
  end if;
end $$;

-- Every 60 s while in a room. Returns false when the room has ended or I am no longer in it
create or replace function public.room_heartbeat(p_room uuid)
returns boolean language plpgsql volatile security definer set search_path = public as $$
begin
  update public.room_members m set seen_at = now()
  from public.rooms r where m.room_id = p_room and m.user_id = auth.uid() and r.id = p_room and r.ended_at is null;
  return found;
end $$;

-- Host only: what is playing. The server stamps `at` with its own clock
create or replace function public.room_set_playing(p_room uuid, p_np jsonb)
returns void language plpgsql volatile security definer set search_path = public as $$
declare prev jsonb;
begin
  if pg_column_size(p_np) > 4000 then raise exception 'too_big'; end if;
  select now_playing into prev from public.rooms where id = p_room and host_id = auth.uid() and ended_at is null for update;
  if not found then raise exception 'not_host'; end if;
  update public.rooms set now_playing = jsonb_build_object(
      'track', p_np->'track', 'positionMs', greatest(0, coalesce((p_np->>'positionMs')::bigint, 0)),
      'at', public.room_epoch_ms(), 'paused', coalesce((p_np->>'paused')::boolean, false), 'playlistId', p_np->>'playlistId')
  where id = p_room;
  if prev is null or prev->'track'->>'id' is distinct from p_np->'track'->>'id' then
    insert into public.room_messages (room_id, user_id, name, avatar, kind, body)
    select p_room, m.user_id, m.name, m.avatar, 'nowPlaying', left(coalesce(p_np->'track'->>'title', ''), 300)
    from public.room_members m where m.room_id = p_room and m.user_id = auth.uid();
  end if;
end $$;

create or replace function public.end_room(p_room uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  update public.rooms set ended_at = now() where id = p_room and host_id = auth.uid() and ended_at is null;
  if found then delete from public.room_tracks where room_id = p_room; end if;
end $$;

-- Chat: members of a live room, at most 5 messages per 10 s each
create or replace function public.send_room_message(p_room uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare m record; b text := left(btrim(coalesce(p_body, '')), 300);
begin
  if b = '' then return; end if;
  select mm.* into m from public.room_members mm join public.rooms r on r.id = mm.room_id
  where mm.room_id = p_room and mm.user_id = auth.uid() and r.ended_at is null;
  if m.user_id is null then raise exception 'not_member'; end if;
  if (select count(*) from public.room_messages where user_id = m.user_id and kind = 'text' and created_at > now() - interval '10 seconds') >= 5 then
    raise exception 'slow_down';
  end if;
  insert into public.room_messages (room_id, user_id, name, avatar, kind, body) values (p_room, m.user_id, m.name, m.avatar, 'text', b);
end $$;

revoke all on function public.is_room_member(uuid), public.room_me(), public.room_json(uuid), public.room_recount(uuid),
  public.free_room_code(), public.create_room(text, text, text, jsonb), public.join_room(text), public.rejoin_room(uuid),
  public.leave_room(uuid), public.room_heartbeat(uuid), public.room_set_playing(uuid, jsonb), public.end_room(uuid),
  public.send_room_message(uuid, text) from public, anon;
grant execute on function public.is_room_member(uuid), public.free_room_code(), public.create_room(text, text, text, jsonb),
  public.join_room(text), public.rejoin_room(uuid), public.leave_room(uuid), public.room_heartbeat(uuid),
  public.room_set_playing(uuid, jsonb), public.end_room(uuid), public.send_room_message(uuid, text) to authenticated;

-- 5) Cleanup every minute ---------------------------------------------------------------------------------------------
create or replace function public.rooms_cleanup()
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  -- host not seen for 15 minutes: the room ends
  update public.rooms r set ended_at = now()
  where r.ended_at is null and not exists (
    select 1 from public.room_members m where m.room_id = r.id and m.is_host and m.seen_at > now() - interval '15 minutes');
  delete from public.room_tracks t using public.rooms r where t.room_id = r.id and r.ended_at is not null;
  -- listeners not seen for 3 minutes (app closed / no network) leave
  with gone as (
    delete from public.room_members m where not m.is_host and m.seen_at < now() - interval '3 minutes'
    returning m.room_id, m.user_id, m.name, m.avatar
  )
  insert into public.room_messages (room_id, user_id, name, avatar, kind)
  select g.room_id, g.user_id, g.name, g.avatar, 'leave' from gone g join public.rooms r on r.id = g.room_id and r.ended_at is null;
  update public.rooms r set listener_count = c.n
  from (select room_id, count(*)::int n from public.room_members group by room_id) c
  where r.id = c.room_id and r.ended_at is null and r.listener_count <> c.n;
  -- ended rooms are kept a day (people who reopen the app see "room ended"), then removed with their chat
  delete from public.rooms where ended_at < now() - interval '1 day';
  delete from public.room_code_attempts where at < now() - interval '10 minutes';
end $$;
revoke all on function public.rooms_cleanup() from public, anon, authenticated;

select cron.schedule('rooms-cleanup', '* * * * *', 'select public.rooms_cleanup()');

-- 6) Realtime ----------------------------------------------------------------------------------------------------------
alter publication supabase_realtime add table public.rooms, public.room_messages;

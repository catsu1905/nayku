-- Music rooms, faster (04/12)
-- 1) send_room_message returns the new row, so the sender shows the message from the reply (no wait for Realtime).
-- 2) create_room takes a playlist's song count without its songs; the songs follow in the background with
--    set_room_tracks (one call per playlist). Older app versions still send the songs inside create_room: still works.

drop function if exists public.send_room_message(uuid, text);
create function public.send_room_message(p_room uuid, p_body text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare m record; b text := left(btrim(coalesce(p_body, '')), 300); row public.room_messages;
begin
  if b = '' then return null; end if;
  select mm.* into m from public.room_members mm join public.rooms r on r.id = mm.room_id
  where mm.room_id = p_room and mm.user_id = auth.uid() and r.ended_at is null;
  if m.user_id is null then raise exception 'not_member'; end if;
  if (select count(*) from public.room_messages where user_id = m.user_id and kind = 'text' and created_at > now() - interval '10 seconds') >= 5 then
    raise exception 'slow_down';
  end if;
  insert into public.room_messages (room_id, user_id, name, avatar, kind, body) values (p_room, m.user_id, m.name, m.avatar, 'text', b)
  returning * into row;
  return to_jsonb(row);
end $$;

create or replace function public.create_room(p_code text, p_name text, p_privacy text, p_playlists jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me record; r public.rooms; c text := p_code; pl jsonb; n int := 0; meta jsonb := '[]'::jsonb; cnt int;
begin
  select * into me from public.room_me();
  if me.uid is null then raise exception 'not_signed_in'; end if;
  if jsonb_typeof(p_playlists) <> 'array' or jsonb_array_length(p_playlists) not between 1 and 10 then raise exception 'bad_playlists'; end if;
  if pg_column_size(p_playlists) > 2000000 then raise exception 'too_big'; end if;
  update public.rooms set ended_at = now() where host_id = me.uid and ended_at is null;
  delete from public.room_tracks t using public.rooms r2 where t.room_id = r2.id and r2.host_id = me.uid and r2.ended_at is not null;
  if c is null or c !~ '^[0-9]{4}$' or exists (select 1 from public.rooms where code = c and ended_at is null) then
    c := public.free_room_code();
  end if;
  for pl in select * from jsonb_array_elements(p_playlists) loop
    cnt := case when jsonb_typeof(pl->'tracks') = 'array' then jsonb_array_length(pl->'tracks')
                when (pl->>'count') ~ '^[0-9]{1,6}$' then (pl->>'count')::int else 0 end;
    meta := meta || jsonb_build_array(jsonb_build_object(
      'source', coalesce(pl->>'source', 'local'), 'id', pl->>'id', 'title', left(coalesce(pl->>'title', ''), 100),
      'thumb', pl->>'thumb', 'count', least(cnt, 500)));
  end loop;
  insert into public.rooms (code, name, privacy, host_id, host_name, host_avatar, playlists)
  values (c, left(btrim(coalesce(nullif(btrim(p_name), ''), me.name)), 40), case when p_privacy = 'private' then 'private' else 'public' end,
          me.uid, me.name, me.avatar, meta)
  returning * into r;
  for pl in select * from jsonb_array_elements(p_playlists) loop
    if jsonb_typeof(pl->'tracks') = 'array' then
      insert into public.room_tracks (room_id, playlist_id, sort, tracks)
      values (r.id, pl->>'id', n, coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(pl->'tracks') e limit 500) s), '[]'::jsonb))
      on conflict (room_id, playlist_id) do nothing;
    end if;
    n := n + 1;
  end loop;
  insert into public.room_members (room_id, user_id, name, avatar, is_host) values (r.id, me.uid, me.name, me.avatar, true);
  return public.room_json(r.id);
end $$;

-- Host only, live room only, and only for a playlist the room lists. At most 500 songs.
create or replace function public.set_room_tracks(p_room uuid, p_playlist text, p_tracks jsonb)
returns void language plpgsql volatile security definer set search_path = public as $$
declare r public.rooms; pos int;
begin
  select * into r from public.rooms where id = p_room and host_id = auth.uid() and ended_at is null;
  if r.id is null then raise exception 'not_host'; end if;
  if jsonb_typeof(p_tracks) <> 'array' then raise exception 'bad_tracks'; end if;
  if pg_column_size(p_tracks) > 600000 then raise exception 'too_big'; end if;
  select o.i - 1 into pos from jsonb_array_elements(r.playlists) with ordinality o(p, i) where o.p->>'id' = p_playlist;
  if pos is null then raise exception 'unknown_playlist'; end if;
  insert into public.room_tracks (room_id, playlist_id, sort, tracks)
  values (p_room, p_playlist, pos, coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(p_tracks) e limit 500) s), '[]'::jsonb))
  on conflict (room_id, playlist_id) do update set tracks = excluded.tracks;
end $$;

revoke all on function public.send_room_message(uuid, text), public.set_room_tracks(uuid, text, jsonb) from public, anon;
grant execute on function public.send_room_message(uuid, text), public.set_room_tracks(uuid, text, jsonb) to authenticated;

// Keeps this phone's player and its music room in step (04/12). Mounted once inside PlayerProvider; renders nothing.
//   Host:     the room starts by playing all its playlists in order. Whenever the song, play/pause or position
//             (a seek) changes, the new state goes to the server (room_set_playing).
//   Listener: plays what the host plays, at the host's position. Re-seeks only when more than 2.5 s off, so a
//             slow network does not make the song stutter.
// Runs while the phone is in a room, also when the room page is closed (the host can browse the app meanwhile).
import { useEffect, useRef } from 'react';
import type { Track } from '../data/mock';
import { playClock, usePlayerPick } from '../player/PlayerProvider';
import { markRoomStarted, publishNowPlaying, roomPlaylistTracks, setRoomPlayerBridge, useActiveRoom, useRoom } from '../data/rooms';
import { log } from '../data/applog';

const DRIFT_S = 2.5;

// where my player is now, in seconds
const myPosition = () => playClock.t + (playClock.playing ? (Date.now() - playClock.at) / 1000 : 0);

export function RoomSync() {
  const a = useActiveRoom();
  if (!a) return null;
  return <Sync key={a.id} id={a.id} host={a.host} start={!!a.start} />;
}

function Sync({ id, host, start }: { id: string; host: boolean; start: boolean }) {
  const { room } = useRoom(id);
  const p = usePlayerPick('track', 'isPlaying', 'loading', 'playTrack', 'togglePlay', 'next', 'prev', 'seekTo');
  const live = useRef(p);
  live.current = p;

  // host controls on the room page drive the host's player
  useEffect(() => {
    if (!host) return;
    setRoomPlayerBridge({
      togglePlay: () => live.current.togglePlay(),
      next: () => live.current.next(),
      prev: () => live.current.prev(),
      isPlaying: () => live.current.isPlaying,
    });
    return () => setRoomPlayerBridge(null);
  }, [host]);

  // ---- Host ------------------------------------------------------------------------------------------------
  const playlistOf = useRef(new Map<string, string>()); // track id → room playlist id
  const startedRef = useRef(false);
  useEffect(() => {
    if (!host || !room) return;
    let alive = true;
    (async () => {
      const lists = await Promise.all(room.playlists.map((pl) => roomPlaylistTracks(id, pl.id).then((t) => [pl.id, t] as const)));
      if (!alive) return;
      const all: Track[] = [];
      for (const [pid, tracks] of lists) for (const t of tracks) {
        if (!playlistOf.current.has(t.id)) playlistOf.current.set(t.id, pid);
        all.push(t);
      }
      if (start && !startedRef.current && all.length) {
        startedRef.current = true;
        markRoomStarted();
        live.current.playTrack(all[0], all, { kind: 'search', id: all[0].id, title: all[0].title, thumb: all[0].thumb });
        log('ui', `phòng nhạc: chủ phòng bắt đầu phát ${all.length} bài`);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, room?.id]);

  const sent = useRef<{ id: string; paused: boolean; pos: number; at: number } | null>(null);
  const publish = useRef<() => void>(() => {});
  publish.current = () => {
    const cur = live.current;
    if (!host || !room?.live || cur.track.id === 'none' || cur.loading) return;
    const pos = myPosition();
    const paused = !cur.isPlaying;
    const prev = sent.current;
    if (prev && prev.id === cur.track.id && prev.paused === paused) {
      // same song and state: only a seek is worth sending (where we should be vs where we are)
      const expected = prev.pos + (paused ? 0 : (Date.now() - prev.at) / 1000);
      if (Math.abs(expected - pos) < DRIFT_S) return;
    }
    sent.current = { id: cur.track.id, paused, pos, at: Date.now() };
    publishNowPlaying(id, { track: cur.track, positionMs: Math.round(pos * 1000), paused, playlistId: playlistOf.current.get(cur.track.id) ?? '' });
  };
  // song / play-pause changes go out at once (after the player settles), seeks are caught by a 3 s check
  useEffect(() => {
    if (!host) return;
    const t = setTimeout(() => publish.current(), 600);
    return () => clearTimeout(t);
  }, [host, p.track.id, p.isPlaying, p.loading]);
  useEffect(() => {
    if (!host) return;
    const t = setInterval(() => publish.current(), 3000);
    return () => clearInterval(t);
  }, [host]);

  // ---- Listener ----------------------------------------------------------------------------------------------
  const np = room?.nowPlaying;
  const follow = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (host || !np || !room?.live) return;
    const target = () => (np.positionMs + (np.paused ? 0 : Date.now() - np.at)) / 1000;
    const cur = live.current;
    if (follow.current) clearInterval(follow.current);
    if (cur.track.id !== np.track.id) {
      cur.playTrack(np.track, [np.track], { kind: 'search', id: np.track.id, title: np.track.title, thumb: np.track.thumb });
    }
    // wait until the song is loaded, then match position and play / pause (up to 20 s)
    const until = Date.now() + 20000;
    follow.current = setInterval(() => {
      const c = live.current;
      if (Date.now() > until) {
        if (follow.current) clearInterval(follow.current);
        return;
      }
      if (c.track.id !== np.track.id || c.loading) return;
      if (np.paused === c.isPlaying) c.togglePlay();
      const want = target();
      if (Math.abs(myPosition() - want) > DRIFT_S && want < (np.track.duration || Infinity)) c.seekTo(want);
      if (follow.current) clearInterval(follow.current);
    }, 500);
    return () => {
      if (follow.current) clearInterval(follow.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, np?.track.id, np?.paused, np?.at, room?.live]);

  return null;
}

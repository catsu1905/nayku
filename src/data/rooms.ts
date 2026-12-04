// MOCK: in-memory, replaced by the Supabase backend (Opus)
// Music rooms (04/12). Everything here lives in memory and is gone when the app closes. The exported names and types
// are the contract for the screens; the real backend keeps them and swaps what is inside.
import { useEffect, useState } from 'react';
import type { Track } from './mock';
import { tracks as MOCK_TRACKS } from './mock';
import { currentAccount } from './auth';
import { getProfile } from './profile';
import { getLikedTracks, getPlaylistTracks } from './db';

export type RoomPrivacy = 'public' | 'private';
export interface RoomPlaylist {
  source: 'local' | 'shared';
  id: string;
  title: string;
  thumb?: string;
  count: number;
}
export interface Room {
  id: string;
  code: string; // 4 digits
  name: string;
  privacy: RoomPrivacy;
  hostId: string;
  hostName: string;
  hostAvatar?: string;
  playlists: RoomPlaylist[];
  live: boolean;
  listenerCount: number;
  nowPlaying?: { track: Track; positionMs: number; at: number; paused: boolean; playlistId: string };
  createdAt: number;
}
export interface RoomMember {
  userId: string;
  name: string;
  avatar?: string;
  isHost: boolean;
}
export interface RoomMessage {
  id: string;
  userId: string;
  name: string;
  avatar?: string;
  text: string;
  at: number;
  kind: 'text' | 'join' | 'leave' | 'nowPlaying';
}

interface State {
  room: Room;
  members: RoomMember[];
  messages: RoomMessage[];
  subs: Set<() => void>;
  reactionSubs: Set<(emoji: string, userId: string) => void>;
  timer?: ReturnType<typeof setInterval>;
  joiners: string[];
  mine: boolean;
}

const rooms = new Map<string, State>();
const usedCodes = new Set<string>();
let seq = 1;
const wrong: number[] = []; // times of wrong codes, for 'too_many_attempts'

const me = () => {
  const acc = currentAccount();
  const p = getProfile();
  return { id: acc?.id ?? 'me', name: p.name, avatar: p.avatar };
};
const notify = (s: State) => s.subs.forEach((f) => f());
const pad4 = (n: number) => String(n).padStart(4, '0');

export async function reserveRoomCode(): Promise<string> {
  let code = '';
  do code = pad4(Math.floor(Math.random() * 10000));
  while (usedCodes.has(code));
  return code;
}

const toTrack = (t: { id: string; title: string; artist: string; color: string; duration: number; thumb?: string; album?: string }): Track => ({
  id: t.id,
  title: t.title,
  artist: t.artist,
  color: t.color,
  duration: t.duration,
  thumb: t.thumb,
  album: t.album,
});

function tracksOf(p: RoomPlaylist): Track[] {
  let list: Track[] = [];
  try {
    list = p.id === 'liked' ? getLikedTracks() : getPlaylistTracks(p.id).map(toTrack);
  } catch {
    list = [];
  }
  return list.length ? list : MOCK_TRACKS;
}

function addMessage(s: State, m: Omit<RoomMessage, 'id' | 'at'>) {
  s.messages = [...s.messages, { ...m, id: `m${seq++}`, at: Date.now() }].slice(-200);
  notify(s);
}

function startPlaying(s: State, playlistId: string, index: number) {
  const pl = s.room.playlists.find((p) => p.id === playlistId) ?? s.room.playlists[0];
  const list = tracksOf(pl);
  const track = list[((index % list.length) + list.length) % list.length];
  s.room = { ...s.room, nowPlaying: { track, positionMs: 0, at: Date.now(), paused: false, playlistId: pl.id } };
  addMessage(s, { userId: 'sys', name: '', text: `${track.title} · ${track.artist}`, kind: 'nowPlaying' });
}

function startFakeActivity(s: State) {
  if (s.timer) return;
  s.timer = setInterval(() => {
    // a fake listener joins every 20 s (so the count animation can be seen)
    const name = s.joiners.shift();
    if (name && s.room.live) {
      s.members = [...s.members, { userId: `f_${name}`, name, isHost: false }];
      s.room = { ...s.room, listenerCount: s.members.length };
      addMessage(s, { userId: `f_${name}`, name, text: '', kind: 'join' });
    }
    // the playing track ends: next one
    const np = s.room.nowPlaying;
    if (np && !np.paused && s.room.live) {
      const pos = np.positionMs + (Date.now() - np.at);
      if (pos >= np.track.duration * 1000) {
        const list = tracksOf(s.room.playlists.find((p) => p.id === np.playlistId) ?? s.room.playlists[0]);
        const i = list.findIndex((t) => t.id === np.track.id);
        startPlaying(s, np.playlistId, i + 1);
      }
    }
  }, 20000);
}

function build(room: Room, mine: boolean, host: { id: string; name: string; avatar?: string }, extraMembers: string[]): State {
  const members: RoomMember[] = [
    { userId: host.id, name: host.name, avatar: host.avatar, isHost: true },
    ...(mine ? [] : [{ userId: me().id, name: me().name, avatar: me().avatar, isHost: false }]),
    ...extraMembers.map((n) => ({ userId: `f_${n}`, name: n, isHost: false })),
  ];
  const s: State = {
    room: { ...room, listenerCount: members.length },
    members,
    messages: [],
    subs: new Set(),
    reactionSubs: new Set(),
    joiners: ['Hà', 'Linh', 'Quân', 'Vy', 'Bảo', 'Chi'],
    mine,
  };
  rooms.set(room.id, s);
  usedCodes.add(room.code);
  addMessage(s, { userId: host.id, name: host.name, text: '', kind: 'join' });
  if (extraMembers[0]) addMessage(s, { userId: `f_${extraMembers[0]}`, name: extraMembers[0], text: 'bài này hay quá 😭', kind: 'text' });
  startPlaying(s, room.playlists[0].id, 0);
  startFakeActivity(s);
  return s;
}

export async function createRoom(p: { code: string; name: string; privacy: RoomPrivacy; playlists: RoomPlaylist[] }): Promise<Room> {
  const u = me();
  const room: Room = {
    id: `room${seq++}`,
    code: p.code,
    name: p.name.trim() || `${u.name}`,
    privacy: p.privacy,
    hostId: u.id,
    hostName: u.name,
    hostAvatar: u.avatar,
    playlists: p.playlists,
    live: true,
    listenerCount: 1,
    createdAt: Date.now(),
  };
  return build(room, true, u, ['Minh', 'An', 'Khoa']).room;
}

// Two public rooms by other people, so the Home list is not empty
function seedRooms() {
  if (rooms.size) return;
  const mk = (name: string, code: string, host: string, extra: string[], titles: string[]) => {
    const pls: RoomPlaylist[] = titles.map((t, i) => ({ source: 'shared', id: `seed_${code}_${i}`, title: t, count: 4 + i * 3 }));
    build(
      { id: `room${seq++}`, code, name, privacy: 'public', hostId: `h_${host}`, hostName: host, playlists: pls, live: true, listenerCount: 0, createdAt: Date.now() - 600000 },
      false,
      { id: `h_${host}`, name: host },
      extra,
    );
  };
  mk('Lofi học bài', '2468', 'Minh', ['Hà', 'Quân', 'Vy', 'Bảo', 'Chi', 'Linh', 'An', 'Khoa'], ['Lofi Girl', 'Rainy Study']);
  mk('Rap Việt 2026', '1357', 'An', ['Khoa', 'Linh'], ['Rap Việt Top 50']);
}

export async function joinRoomByCode(code: string): Promise<Room> {
  seedRooms();
  const now = Date.now();
  while (wrong.length && now - wrong[0] > 60000) wrong.shift();
  if (wrong.length >= 5) throw new Error('too_many_attempts');
  const s = [...rooms.values()].find((r) => r.room.code === code);
  if (!s) {
    wrong.push(now);
    throw new Error('not_found');
  }
  if (!s.room.live) throw new Error('ended');
  return s.room;
}

export async function listPublicRooms(): Promise<Room[]> {
  seedRooms();
  return [...rooms.values()].filter((s) => s.room.privacy === 'public' && s.room.live).map((s) => s.room).sort((a, b) => b.listenerCount - a.listenerCount);
}

export async function roomPlaylistTracks(roomId: string, playlistId: string): Promise<Track[]> {
  const s = rooms.get(roomId);
  const pl = s?.room.playlists.find((p) => p.id === playlistId);
  if (!pl) return [];
  return tracksOf(pl);
}

export function useRoom(roomId: string): { room: Room | null; members: RoomMember[]; messages: RoomMessage[]; status: 'loading' | 'live' | 'ended' | 'error' } {
  const [, force] = useState(0);
  useEffect(() => {
    const s = rooms.get(roomId);
    if (!s) return;
    const f = () => force((v) => v + 1);
    s.subs.add(f);
    return () => {
      s.subs.delete(f);
    };
  }, [roomId]);
  const s = rooms.get(roomId);
  if (!s) return { room: null, members: [], messages: [], status: 'error' };
  return { room: s.room, members: s.members, messages: s.messages, status: s.room.live ? 'live' : 'ended' };
}

export async function sendMessage(roomId: string, text: string): Promise<void> {
  const s = rooms.get(roomId);
  const body = text.trim().slice(0, 300);
  if (!s || !body) return;
  const u = me();
  addMessage(s, { userId: u.id, name: u.name, avatar: u.avatar, text: body, kind: 'text' });
  // a fake listener answers
  const other = s.members.find((m) => m.userId.startsWith('f_'));
  if (other) setTimeout(() => addMessage(s, { userId: other.userId, name: other.name, text: '🔥', kind: 'text' }), 1800);
}

export function sendReaction(roomId: string, emoji: string): void {
  const s = rooms.get(roomId);
  if (!s) return;
  const u = me();
  s.reactionSubs.forEach((f) => f(emoji, u.id));
  // someone else reacts back
  setTimeout(() => s.reactionSubs.forEach((f) => f(emoji, 'f_x')), 700);
}

export function onReaction(roomId: string, cb: (emoji: string, userId: string) => void): () => void {
  const s = rooms.get(roomId);
  if (!s) return () => {};
  s.reactionSubs.add(cb);
  return () => {
    s.reactionSubs.delete(cb);
  };
}

export async function hostControl(roomId: string, action: 'play' | 'pause' | 'next' | 'prev'): Promise<void> {
  const s = rooms.get(roomId);
  const np = s?.room.nowPlaying;
  if (!s || !np || !s.mine) return;
  if (action === 'play' || action === 'pause') {
    const pos = np.positionMs + (np.paused ? 0 : Date.now() - np.at);
    s.room = { ...s.room, nowPlaying: { ...np, positionMs: pos, at: Date.now(), paused: action === 'pause' } };
    notify(s);
    return;
  }
  const list = tracksOf(s.room.playlists.find((p) => p.id === np.playlistId) ?? s.room.playlists[0]);
  const i = list.findIndex((t) => t.id === np.track.id);
  startPlaying(s, np.playlistId, action === 'next' ? i + 1 : i - 1);
}

export async function endLive(roomId: string): Promise<void> {
  const s = rooms.get(roomId);
  if (!s || !s.mine) return;
  s.room = { ...s.room, live: false };
  if (s.timer) clearInterval(s.timer);
  usedCodes.delete(s.room.code);
  notify(s);
}

export function leaveRoom(roomId: string): void {
  const s = rooms.get(roomId);
  if (!s) return;
  const u = me();
  s.members = s.members.filter((m) => m.userId !== u.id || m.isHost);
  s.room = { ...s.room, listenerCount: s.members.length };
  if (!s.mine) addMessage(s, { userId: u.id, name: u.name, text: '', kind: 'leave' });
  notify(s);
}

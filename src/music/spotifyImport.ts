// Import a Spotify playlist or album (28/11). Spotify's Web API no longer gives other people's playlists to small apps,
// so we read the public embed page (open.spotify.com/embed/...) right on the phone: it carries the name, cover and
// the first ~100 tracks. Longer playlists are read through the web player's own route (pathfinder, below) with the
// anonymous token the embed page carries, then api.spotify.com as a fallback; if Spotify refuses both, the import keeps
// what it got and says how many were left out.
// Each Spotify track is then looked up by title + artist in ZYX's own catalogue and the closest version is kept.
import { log } from '../data/applog';
import { kvGet, kvSet } from '../data/db';
import type { Track } from '../data/mock';
import { toTrack, ytmusic } from './lazy';
import type { Song } from './ytmusic';

export type SpotifyKind = 'playlist' | 'album';
export type SpotifyTrack = { title: string; artists: string[]; duration: number /* seconds, 0 = unknown */ };
// cut: Spotify stopped us after `at` songs (429). waitSec = how long it asked us to wait, when it said
export type SpotifyList = { kind: SpotifyKind; id: string; name: string; cover?: string; tracks: SpotifyTrack[]; total: number; cut?: { at: number; waitSec?: number } };

// The desktop web player: on a phone User-Agent Spotify serves mobile-web-player, which has no fetchPlaylist query (29/11)
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

// open.spotify.com/playlist/ID, open.spotify.com/intl-vi/album/ID, spotify:playlist:ID
function parseRef(text: string): { kind: SpotifyKind; id: string } | null {
  const m = text.match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(playlist|album)[/:]([A-Za-z0-9]{10,40})/i);
  return m ? { kind: m[1].toLowerCase() as SpotifyKind, id: m[2] } : null;
}

// Share links (spotify.link/…, spotify.app.link/…) redirect to open.spotify.com: follow them
export async function resolveLink(text: string): Promise<{ kind: SpotifyKind; id: string } | null> {
  const direct = parseRef(text);
  if (direct) return direct;
  const url = text.match(/https?:\/\/\S+/)?.[0];
  if (!url || !/spotify/i.test(url)) return null;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const found = parseRef(res.url) ?? parseRef(await res.text());
    log('music', `spotify import: short link → ${found ? `${found.kind} ${found.id}` : 'nothing found'}`);
    return found;
  } catch (e) {
    log('error', `spotify import: short link failed: ${String(e)}`);
    return null;
  }
}

// Walk the page's JSON and pick out what we need without depending on its exact shape (Spotify reshuffles it often)
function walk(v: unknown, visit: (o: Record<string, unknown>) => void, depth = 0) {
  if (depth > 40 || v == null || typeof v !== 'object') return;
  if (Array.isArray(v)) {
    for (const x of v) walk(x, visit, depth + 1);
    return;
  }
  visit(v as Record<string, unknown>);
  for (const x of Object.values(v as Record<string, unknown>)) walk(x, visit, depth + 1);
}

const splitArtists = (s: unknown) =>
  typeof s === 'string' ? s.split(/,\s*|\s*&\s*|\s+feat\.?\s+/i).map((a) => a.trim()).filter(Boolean) : [];

function fromEmbed(json: unknown, kind: SpotifyKind, id: string): SpotifyList | null {
  let entity: Record<string, unknown> | null = null;
  let token: string | undefined;
  walk(json, (o) => {
    if (!entity && Array.isArray(o.trackList) && typeof (o.name ?? o.title) === 'string') entity = o;
    if (!token && typeof o.accessToken === 'string') token = o.accessToken;
  });
  if (!entity) return null;
  const e = entity as Record<string, unknown>;
  const tracks: SpotifyTrack[] = [];
  for (const t of e.trackList as Record<string, unknown>[]) {
    const title = typeof t.title === 'string' ? t.title : '';
    if (!title) continue;
    const dur = typeof t.duration === 'number' ? t.duration : 0;
    tracks.push({ title, artists: splitArtists(t.subtitle), duration: Math.round(dur / 1000) });
  }
  let cover: string | undefined;
  walk(e.coverArt ?? e.visualIdentity ?? e, (o) => {
    if (!cover && typeof o.url === 'string' && /^https:\/\/.*(scdn|spotifycdn|mosaic)/.test(o.url)) cover = o.url;
  });
  const list: SpotifyList & { token?: string; seen?: number } = { kind, id, name: String(e.name ?? e.title), cover, tracks, total: tracks.length };
  list.token = token;
  // Entries the page lists, including the ones skipped above (no title): paging must continue from here
  list.seen = (e.trackList as unknown[]).length;
  return list;
}

async function fetchEmbed(kind: SpotifyKind, id: string): Promise<(SpotifyList & { token?: string; seen?: number }) | null> {
  const res = await fetch(`https://open.spotify.com/embed/${kind}/${id}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' } });
  if (!res.ok) {
    log('error', `spotify import: embed page ${res.status}`);
    return null;
  }
  const html = await res.text();
  const raw = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) {
    log('error', `spotify import: no page data (${html.length} bytes)`);
    return null;
  }
  return fromEmbed(JSON.parse(raw), kind, id);
}

// Tracks after the first page, with the embed page's anonymous token. Stops quietly when Spotify says no
async function fetchRest(kind: SpotifyKind, id: string, token: string, from: number): Promise<{ tracks: SpotifyTrack[]; total: number | null; refused?: { status: number; waitSec?: number } }> {
  const out: SpotifyTrack[] = [];
  let total: number | null = null;
  let refused: { status: number; waitSec?: number } | undefined;
  let url: string | null = `https://api.spotify.com/v1/${kind}s/${id}/tracks?offset=${from}&limit=50`;
  let retries = 0;
  for (let page = 0; url && page < 100; page++) {
    const res: Response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      // 429 = Spotify asks us to slow down; Retry-After says for how long (seconds). Wait if it's short, else give up
      const after = res.headers.get('retry-after');
      const wait = Number(after);
      log('music', `spotify import: more tracks refused (${res.status}) after ${from + out.length} · retry-after ${after ?? '-'} · try ${retries + 1}`);
      if (res.status === 429 && retries < 2 && Number.isFinite(wait) && wait <= 5) {
        retries++;
        page--;
        await new Promise((r) => setTimeout(r, Math.max(1, wait) * 1000 + 300));
        continue;
      }
      refused = { status: res.status, waitSec: Number.isFinite(wait) && wait > 0 ? wait : undefined };
      break;
    }
    retries = 0;
    const data = (await res.json()) as { items?: unknown[]; next?: string | null; total?: number };
    total = data.total ?? total;
    for (const it of data.items ?? []) {
      const t = ((it as { track?: unknown }).track ?? it) as { name?: string; artists?: { name?: string }[]; duration_ms?: number; type?: string };
      if (!t?.name || (t.type && t.type !== 'track')) continue;
      out.push({ title: t.name, artists: (t.artists ?? []).map((a) => a.name ?? '').filter(Boolean), duration: Math.round((t.duration_ms ?? 0) / 1000) });
    }
    url = data.next ?? null;
  }
  return { tracks: out, total, refused };
}

// ---------------- Pathfinder (29/11) ----------------
// api.spotify.com answers the embed page's anonymous token with 429 after a few big imports (once: wait 23 hours).
// Spotify's own web player reads playlists through its GraphQL endpoint ("pathfinder") with the same kind of token,
// one persisted query per page: fetchPlaylist(uri, offset, limit). The query is named by a sha256 hash that lives in
// the web player's JavaScript and changes from time to time, so we read it from there and keep it for a week.
// Unofficial, like the embed page: if anything here breaks we fall back to the old route and say what happened.
const HASH_KEY = 'zyx.spotifyPathfinderHash';
const HASH_TTL = 7 * 24 * 3600 * 1000;
const PF_PAGE = 100;

async function pathfinderHash(fresh: boolean): Promise<string | null> {
  const kept = kvGet<{ hash: string; at: number }>(HASH_KEY);
  if (!fresh && kept && Date.now() - kept.at < HASH_TTL) return kept.hash;
  const t0 = Date.now();
  try {
    const html = await (await fetch('https://open.spotify.com/', { headers: { 'User-Agent': DESKTOP_UA, 'Accept-Language': 'en' } })).text();
    const scripts = [...new Set(html.match(/https:\/\/open\.spotifycdn\.com\/cdn\/build\/[^"'\s]+?\.js/g) ?? [])];
    // the main web-player bundle first (not vendor~…): that's where the queries have been so far
    const rank = (u: string) => (/\/web-player\.[0-9a-f]+\.js$/.test(u) ? 0 : /vendor/.test(u) ? 2 : 1);
    scripts.sort((a, b) => rank(a) - rank(b));
    log('music', `spotify import: web player page ${html.length} bytes, scripts: ${scripts.map((u) => u.split('/').pop()).join(', ') || 'none'}`);
    for (const src of scripts.slice(0, 8)) {
      const js = await (await fetch(src, { headers: { 'User-Agent': DESKTOP_UA } })).text();
      const m = js.match(/["']fetchPlaylist["']\s*,\s*["']query["']\s*,\s*["']([0-9a-f]{64})["']/);
      // Not in the usual shape: log what's around the name so the next fix is a quick one
      const at = m ? -1 : js.indexOf('fetchPlaylist');
      log('music', `spotify import: ${src.split('/').pop()} ${Math.round(js.length / 1024)}KB → ${m ? 'query found' : at >= 0 ? `name found, unknown shape: ${js.slice(Math.max(0, at - 60), at + 140)}` : 'no query'}`);
      if (m) {
        kvSet(HASH_KEY, { hash: m[1], at: Date.now() });
        log('music', `spotify import: pathfinder query ${m[1].slice(0, 8)}… in ${Date.now() - t0}ms`);
        return m[1];
      }
    }
  } catch (e) {
    log('error', `spotify import: reading the web player failed: ${String(e)}`);
  }
  return kept?.hash ?? null;
}

type PfItem = { itemV2?: { data?: { __typename?: string; name?: string; trackDuration?: { totalMilliseconds?: number }; artists?: { items?: { profile?: { name?: string } }[] } } } };

async function pathfinderPage(token: string, hash: string, id: string, offset: number) {
  const variables = { uri: `spotify:playlist:${id}`, offset, limit: PF_PAGE };
  const extensions = { persistedQuery: { version: 1, sha256Hash: hash } };
  const headers = { Authorization: `Bearer ${token}`, 'User-Agent': UA, 'app-platform': 'WebPlayer', Accept: 'application/json', 'Accept-Language': 'en' };
  // v2 takes a POST body; v1 the same thing as query parameters. Try v2 and drop to v1 if it isn't happy
  let res = await fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json;charset=UTF-8' },
    body: JSON.stringify({ variables, operationName: 'fetchPlaylist', extensions }),
  });
  if (!res.ok && res.status !== 429 && res.status !== 401) {
    log('music', `spotify import: pathfinder v2 answered ${res.status}, trying v1`);
    const q = `operationName=fetchPlaylist&variables=${encodeURIComponent(JSON.stringify(variables))}&extensions=${encodeURIComponent(JSON.stringify(extensions))}`;
    res = await fetch(`https://api-partner.spotify.com/pathfinder/v1/query?${q}`, { headers });
  }
  const body = res.ok ? ((await res.json()) as { data?: { playlistV2?: { __typename?: string; content?: { totalCount?: number; items?: PfItem[] } } }; errors?: { message?: string }[] }) : null;
  return { status: res.status, body, retryAfter: res.headers.get('retry-after') };
}

// Every track of a playlist, in order, or null (and why) when this route doesn't work right now
async function fetchByPathfinder(id: string, token: string): Promise<{ tracks: SpotifyTrack[]; total: number } | { fail: string; waitSec?: number }> {
  let hash = await pathfinderHash(false);
  if (!hash) return { fail: 'query not found in the web player' };
  const tracks: SpotifyTrack[] = [];
  let total = Infinity;
  let refreshed = false;
  for (let offset = 0, page = 0; offset < total && page < 100; page++) {
    const r = await pathfinderPage(token, hash, id, offset);
    const content = r.body?.data?.playlistV2?.content;
    if (!content?.items) {
      const why = r.body?.errors?.[0]?.message ?? r.body?.data?.playlistV2?.__typename ?? `HTTP ${r.status}`;
      log('music', `spotify import: pathfinder page at ${offset}: ${why}${r.retryAfter ? ` · retry-after ${r.retryAfter}` : ''}`);
      // a stale query hash: read the web player again, once
      if (!refreshed && /persist|not ?found|unknown|hash/i.test(why) && r.status !== 429) {
        refreshed = true;
        hash = (await pathfinderHash(true)) ?? hash;
        page--;
        continue;
      }
      const wait = Number(r.retryAfter);
      return { fail: why, waitSec: Number.isFinite(wait) && wait > 0 ? wait : undefined };
    }
    total = content.totalCount ?? offset + content.items.length;
    for (const it of content.items) {
      const d = it.itemV2?.data;
      if (!d?.name || (d.__typename && d.__typename !== 'Track')) continue;
      tracks.push({
        title: d.name,
        artists: (d.artists?.items ?? []).map((a) => a.profile?.name ?? '').filter(Boolean),
        duration: Math.round((d.trackDuration?.totalMilliseconds ?? 0) / 1000),
      });
    }
    log('music', `spotify import: pathfinder ${offset}+${content.items.length} of ${total}`);
    if (!content.items.length) break;
    offset += content.items.length;
  }
  return { tracks, total: Number.isFinite(total) ? total : tracks.length };
}

// Lists read in the last 24 hours: importing the same playlist again doesn't ask Spotify again (29/11)
const CACHE_KEY = 'zyx.spotifyLists';
const CACHE_TTL = 24 * 3600 * 1000;
type Cached = { at: number; list: SpotifyList };
function cachedList(kind: SpotifyKind, id: string): SpotifyList | null {
  const c = kvGet<Record<string, Cached>>(CACHE_KEY)?.[`${kind}:${id}`];
  return c && Date.now() - c.at < CACHE_TTL && !c.list.cut ? c.list : null;
}
function keepList(list: SpotifyList) {
  if (list.cut) return; // an incomplete list is worth trying again
  const all = kvGet<Record<string, Cached>>(CACHE_KEY) ?? {};
  all[`${list.kind}:${list.id}`] = { at: Date.now(), list };
  kvSet(CACHE_KEY, Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 5)));
}

export async function fetchSpotifyList(text: string): Promise<SpotifyList | null> {
  const ref = await resolveLink(text.trim());
  if (!ref) return null;
  const hit = cachedList(ref.kind, ref.id);
  if (hit) {
    log('music', `spotify import: "${hit.name}" ${hit.tracks.length}/${hit.total} tracks from the 24h cache`);
    return hit;
  }
  const t0 = Date.now();
  const list = await fetchEmbed(ref.kind, ref.id);
  if (!list) return null;
  // The embed page stops at about 100 tracks (albums: 50): try to get the rest. Count what the page listed, not what
  // we kept: a playlist with one unplayable entry used to show 99 and never asked for more (v1.2.0)
  const seen = list.seen ?? list.tracks.length;
  log('music', `spotify import: page listed ${seen}, kept ${list.tracks.length}, token ${list.token ? 'yes' : 'no'}`);
  // Playlists: the web player's route first, for the whole list (keeps Spotify's own order and count)
  let done = false;
  if (list.token && ref.kind === 'playlist' && seen >= 90) {
    try {
      const pf = await fetchByPathfinder(ref.id, list.token);
      if ('tracks' in pf && pf.tracks.length >= list.tracks.length) {
        list.tracks = pf.tracks;
        list.total = Math.max(pf.total, pf.tracks.length);
        done = true;
        log('music', `spotify import: pathfinder read ${pf.tracks.length}/${pf.total}`);
      } else {
        log('music', `spotify import: pathfinder not used: ${'fail' in pf ? pf.fail : `only ${pf.tracks.length} tracks`}`);
      }
    } catch (e) {
      log('error', `spotify import: pathfinder failed: ${String(e)}`);
    }
  }
  // Old route (albums, or when the one above didn't work): api.spotify.com from where the page stopped
  if (!done && list.token && seen >= (ref.kind === 'album' ? 45 : 90)) {
    try {
      const more = await fetchRest(ref.kind, ref.id, list.token, seen);
      log('music', `spotify import: paging got ${more.tracks.length} more (total ${more.total ?? '?'})`);
      list.tracks.push(...more.tracks);
      if (more.total != null) list.total = Math.max(more.total, list.tracks.length);
      if (more.refused) list.cut = { at: list.tracks.length, waitSec: more.refused.waitSec };
    } catch (e) {
      log('error', `spotify import: paging failed: ${String(e)}`);
    }
  }
  list.total = Math.max(list.total, list.tracks.length);
  delete list.token;
  delete list.seen;
  keepList(list);
  log('music', `spotify import: "${list.name}" ${list.tracks.length}/${list.total} tracks in ${Date.now() - t0}ms`);
  return list;
}

// ---------------- Matching ----------------
const VERSION_WORDS = ['remix', 'live', 'acoustic', 'instrumental', 'karaoke', 'cover', 'sped up', 'slowed', 'lofi', 'lo-fi', 'nightcore', 'remaster'];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
// Title without "(feat. …)", "- Remastered 2011" and the like
const core = (s: string) => norm(s.replace(/\s*[([].*?[)\]]/g, ' ').replace(/\s+-\s+.*$/, ''));
const words = (s: string) => new Set(s.split(' ').filter((w) => w.length > 0));
function overlap(a: string, b: string) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.max(A.size, B.size);
}
const versionOf = (s: string) => VERSION_WORDS.filter((w) => norm(s).includes(w)).sort().join(',');

function score(want: SpotifyTrack, got: Song): number {
  const title = core(want.title) === core(got.title) ? 1 : overlap(core(want.title), core(got.title));
  const gotArtists = norm(got.artist);
  const artist = want.artists.length ? (want.artists.some((a) => norm(a) && gotArtists.includes(norm(a))) ? 1 : 0) : 0.5;
  let length = 0.5;
  if (want.duration && got.duration) {
    const d = Math.abs(want.duration - got.duration);
    length = d <= 3 ? 1 : d <= 10 ? 0.7 : d <= 30 ? 0.3 : 0;
  }
  // A remix / live / sped-up version only when Spotify's track is that version too
  const version = versionOf(want.title) === versionOf(got.title) ? 0 : -0.25;
  return title * 0.5 + artist * 0.3 + length * 0.2 + version;
}

export const MATCH_MIN = 0.55;

export async function matchTrack(want: SpotifyTrack): Promise<Track | null> {
  const q = `${want.title.replace(/\s*[([].*?[)\]]/g, '')} ${want.artists[0] ?? ''}`.trim();
  let songs: Song[] = [];
  try {
    songs = await ytmusic().searchSongs(q);
  } catch {
    try {
      songs = await ytmusic().searchSongs(q); // one retry: the first search after a while can time out
    } catch (e) {
      log('error', `spotify import: search failed for "${q}": ${String(e)}`);
      return null;
    }
  }
  let best: Song | null = null;
  let bestScore = -1;
  for (const s of songs.slice(0, 8)) {
    const sc = score(want, s);
    if (sc > bestScore) {
      best = s;
      bestScore = sc;
    }
  }
  return best && bestScore >= MATCH_MIN ? toTrack(best) : null;
}

// Look up every track, a few at a time, keeping Spotify's order. onProgress(done, found)
export async function matchAll(
  tracks: SpotifyTrack[],
  onProgress: (done: number, found: number) => void,
  cancelled: () => boolean
): Promise<(Track | null)[]> {
  const out: (Track | null)[] = new Array(tracks.length).fill(null);
  let next = 0;
  let done = 0;
  let found = 0;
  // Smoothness (28/11, Tyson: the page stuttered a little while matching): each search result is parsed on the JS
  // thread, so run 3 at a time, give the UI a frame between searches, and redraw the progress at most ~4 times a second
  let shownAt = 0;
  const report = (force = false) => {
    const now = Date.now();
    if (!force && now - shownAt < 250) return;
    shownAt = now;
    onProgress(done, found);
  };
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const worker = async () => {
    while (next < tracks.length && !cancelled()) {
      const i = next++;
      out[i] = await matchTrack(tracks[i]);
      done++;
      if (out[i]) found++;
      report();
      await frame();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  report(true);
  return out;
}

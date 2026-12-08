// Nayku: read the user's own YouTube Music library (all playlists, private ones and Liked Music included).
//
// How: the user signs in to YouTube Music themselves in a WebView (Google's own page; Nayku never sees the password
// or the cookies). This script is injected into music.youtube.com and asks YouTube Music's internal API for the
// library from INSIDE that signed-in page (same-origin fetch, so the browser adds the session cookies), then posts
// plain playlist/song data back to the app. Nothing is stored except the imported playlists.
//
// It must stay a plain string: Hermes compiles app code to bytecode, so Function.toString() has no source to inject.
// No backticks and no "${" inside.

export type LibPlaylist = { id: string; title: string; subtitle: string; thumb: string | null };
export type LibSong = { id: string; title: string; artist: string; album?: string; duration?: number; thumb?: string };
export type BridgeMessage =
  | { type: 'ready'; loggedIn: boolean; url: string }
  | { type: 'playlists'; playlists: LibPlaylist[] }
  | { type: 'songs'; id: string; songs: LibSong[] }
  | { type: 'error'; id?: string; msg: string };

export const LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=' +
  encodeURIComponent('https://music.youtube.com/');

// Desktop Safari: Google lets it sign in, and music.youtube.com then serves the desktop site whose ytcfg the script reads
export const WEB_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

export const listPlaylistsJS = 'window.__nayku && window.__nayku.list(); true;';
export const songsJS = (id: string) => 'window.__nayku && window.__nayku.songs(' + JSON.stringify(id) + '); true;';

export const BRIDGE_JS = String.raw`
(function () {
  if (location.hostname !== 'music.youtube.com') return;
  var post = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var cfg = function (k) { try { return window.ytcfg && window.ytcfg.get(k); } catch (e) { return undefined; } };
  if (window.__nayku) { post({ type: 'ready', loggedIn: !!cfg('LOGGED_IN'), url: location.href }); return; }

  function cookie(n) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + n.replace(/[-.]/g, '\\$&') + '=([^;]*)'));
    return m ? m[1] : null;
  }
  async function sha1(s) {
    var b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  }
  async function headers() {
    var h = { 'Content-Type': 'application/json', 'X-Goog-AuthUser': String(cfg('SESSION_INDEX') || 0), 'X-Origin': location.origin };
    var sap = cookie('SAPISID') || cookie('__Secure-3PAPISID');
    if (sap) {
      var ts = Math.floor(Date.now() / 1000);
      h['Authorization'] = 'SAPISIDHASH ' + ts + '_' + (await sha1(ts + ' ' + sap + ' ' + location.origin));
    }
    var vd = cfg('VISITOR_DATA');
    if (vd) h['X-Goog-Visitor-Id'] = vd;
    return h;
  }
  async function call(body, query) {
    var key = cfg('INNERTUBE_API_KEY');
    var url = '/youtubei/v1/browse?prettyPrint=false' + (key ? '&key=' + key : '') + (query || '');
    var payload = Object.assign({ context: cfg('INNERTUBE_CONTEXT') }, body);
    var r = await fetch(url, { method: 'POST', credentials: 'include', headers: await headers(), body: JSON.stringify(payload) });
    if (!r.ok) throw new Error('YouTube Music answered HTTP ' + r.status);
    return r.json();
  }
  function findAll(o, k, out) {
    out = out || [];
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) findAll(o[i], k, out); }
    else if (o && typeof o === 'object') { for (var key in o) { if (key === k) out.push(o[key]); findAll(o[key], k, out); } }
    return out;
  }
  function text(x) { return !x ? '' : x.simpleText || (x.runs || []).map(function (r) { return r.text; }).join(''); }
  function pageType(r) {
    try { return r.navigationEndpoint.browseEndpoint.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig.pageType; } catch (e) { return ''; }
  }
  function lastThumb(list) { return list && list.length ? list[list.length - 1].url : null; }
  function continuation(scopes) {
    for (var i = 0; i < scopes.length; i++) {
      var items = findAll(scopes[i], 'continuationItemRenderer');
      for (var j = 0; j < items.length; j++) {
        var t = items[j] && items[j].continuationEndpoint && items[j].continuationEndpoint.continuationCommand && items[j].continuationEndpoint.continuationCommand.token;
        if (t) return { token: t, old: false };
      }
      var n = findAll(scopes[i], 'nextContinuationData')[0];
      if (n && n.continuation) return { token: n.continuation, old: true };
    }
    return null;
  }
  // Pages of one browse id: first page, then continuation pages, until max items or no more pages
  async function browseAll(browseId, max, scopeOf, parse) {
    var r = await call({ browseId: browseId });
    var scopes = scopeOf(r);
    var items = parse(scopes);
    var c = continuation(scopes);
    for (var pages = 0; c && items.length < max && pages < 60; pages++) {
      r = c.old ? await call({}, '&ctoken=' + c.token + '&continuation=' + c.token + '&type=next') : await call({ continuation: c.token });
      scopes = scopeOf(r);
      var more = parse(scopes);
      if (!more.length) break;
      items = items.concat(more);
      c = continuation(scopes);
    }
    return items.slice(0, max);
  }

  function parsePlaylists(scopes) {
    var out = [];
    findAll(scopes, 'musicTwoRowItemRenderer').forEach(function (it) {
      var id = it.navigationEndpoint && it.navigationEndpoint.browseEndpoint && it.navigationEndpoint.browseEndpoint.browseId;
      if (!id || id.indexOf('VL') !== 0) return;
      var th = it.thumbnailRenderer && it.thumbnailRenderer.musicThumbnailRenderer && it.thumbnailRenderer.musicThumbnailRenderer.thumbnail;
      out.push({ id: id.slice(2), title: text(it.title) || 'Playlist', subtitle: text(it.subtitle), thumb: lastThumb(th && th.thumbnails) });
    });
    return out;
  }
  // Only the playlist's own song list: an editable playlist also carries a "Suggestions" shelf, which must not be imported
  function songScopes(r) {
    var s = findAll(r, 'musicPlaylistShelfRenderer').concat(findAll(r, 'musicPlaylistShelfContinuation'), findAll(r, 'appendContinuationItemsAction'));
    return s.length ? s : [r];
  }
  function parseDuration(s) {
    var p = String(s || '').trim().split(':');
    if (p.length < 2 || p.length > 3) return undefined;
    var t = 0;
    for (var i = 0; i < p.length; i++) { var n = parseInt(p[i], 10); if (isNaN(n)) return undefined; t = t * 60 + n; }
    return t;
  }
  function parseSongs(scopes) {
    var out = [];
    findAll(scopes, 'musicResponsiveListItemRenderer').forEach(function (it) {
      var cols = it.flexColumns || [];
      var col = function (i) { return cols[i] && cols[i].musicResponsiveListItemFlexColumnRenderer && cols[i].musicResponsiveListItemFlexColumnRenderer.text; };
      var id = it.playlistItemData && it.playlistItemData.videoId;
      if (!id) { var w = findAll(it, 'watchEndpoint')[0]; id = w && w.videoId; }
      var title = text(col(0));
      if (!id || !title) return; // unavailable / removed songs
      var runs = ((col(1) && col(1).runs) || []).concat((col(2) && col(2).runs) || []);
      var artists = runs.filter(function (r) { var p = pageType(r); return p === 'MUSIC_PAGE_TYPE_ARTIST' || p === 'MUSIC_PAGE_TYPE_USER_CHANNEL'; }).map(function (r) { return r.text; });
      var album = runs.filter(function (r) { return pageType(r) === 'MUSIC_PAGE_TYPE_ALBUM'; }).map(function (r) { return r.text; })[0];
      var fixed = it.fixedColumns && it.fixedColumns[0] && it.fixedColumns[0].musicResponsiveListItemFixedColumnRenderer;
      var th = it.thumbnail && it.thumbnail.musicThumbnailRenderer && it.thumbnail.musicThumbnailRenderer.thumbnail;
      out.push({
        id: id,
        title: title,
        artist: artists.length ? artists.join(', ') : (runs[0] && runs[0].text) || '',
        album: album,
        duration: parseDuration(text(fixed && fixed.text)),
        thumb: lastThumb(th && th.thumbnails) || undefined,
      });
    });
    return out;
  }

  window.__nayku = {
    list: async function () {
      try {
        var pls = await browseAll('FEmusic_liked_playlists', 1000, function (r) { return [r]; }, parsePlaylists);
        var seen = {};
        pls = pls.filter(function (p) { if (seen[p.id]) return false; seen[p.id] = 1; return true; });
        if (!seen['LM']) pls.unshift({ id: 'LM', title: 'Liked Music', subtitle: '', thumb: null });
        post({ type: 'playlists', playlists: pls });
      } catch (e) {
        post({ type: 'error', msg: String((e && e.message) || e) });
      }
    },
    songs: async function (id) {
      try {
        var songs = await browseAll('VL' + id, 1000, songScopes, parseSongs);
        post({ type: 'songs', id: id, songs: songs });
      } catch (e) {
        post({ type: 'error', id: id, msg: String((e && e.message) || e) });
      }
    },
  };
  post({ type: 'ready', loggedIn: !!cfg('LOGGED_IN'), url: location.href });
})();
true;
`;

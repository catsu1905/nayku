// Keeps the "Now Playing" home screen widget in step with the player, and lets its buttons
// (prev / play-pause / next) drive the player while the app is alive (it is, while music plays).
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePlayerPick } from '../player/PlayerProvider';

type WidgetsModule = typeof import('expo-widgets');
type FsModule = typeof import('expo-file-system/legacy');

let mods: { widgets: WidgetsModule; fs: FsModule; widget: typeof import('../../widgets/NowPlaying').default } | null | undefined;
function load() {
  if (mods !== undefined) return mods;
  try {
    mods = {
      widgets: require('expo-widgets'),
      fs: require('expo-file-system/legacy'),
      widget: require('../../widgets/NowPlaying').default,
    };
  } catch {
    mods = null; // no native module (Expo Go, Android without widgets): stay quiet
  }
  return mods;
}

// YouTube Music covers come in big sizes; a widget only needs a small one
function smallThumb(url: string) {
  return url
    .replace(/=w\d+-h\d+[^/]*$/, '=w240-h240-l90-rj')
    .replace(/\/(maxresdefault|sddefault|hq720)\.jpg/, '/hqdefault.jpg');
}

export default function WidgetSync() {
  const { track, isPlaying, togglePlay, next, prev } = usePlayerPick('track', 'isPlaying', 'togglePlay', 'next', 'prev');
  const actions = useRef({ togglePlay, next, prev });
  actions.current = { togglePlay, next, prev };
  const artFor = useRef<{ id: string; path: string }>({ id: '', path: '' });

  // Buttons on the widget
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const m = load();
    if (!m) return;
    const sub = m.widgets.addUserInteractionListener((e) => {
      if (e.source !== 'NowPlaying') return;
      if (e.target === 'toggle') actions.current.togglePlay();
      else if (e.target === 'next') actions.current.next();
      else if (e.target === 'prev') actions.current.prev();
    });
    return () => sub.remove();
  }, []);

  // Song / play state → widget
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const m = load();
    if (!m) return;
    let cancelled = false;
    const none = track.id === 'none';
    const push = (art: string) => {
      if (cancelled) return;
      try {
        m.widget.updateSnapshot({
          title: none ? 'Nayku' : track.title,
          artist: none ? 'Belum ada lagu' : track.artist,
          art,
          playing: isPlaying,
        });
      } catch {}
    };

    if (none || !track.thumb || !m.widgets.widgetsDirectory) {
      push('');
      return;
    }
    if (artFor.current.id === track.id) {
      push(artFor.current.path);
      return;
    }
    // Text first, so the widget never waits on the cover download
    push('');
    const id = setTimeout(async () => {
      try {
        const dir = m.widgets.widgetsDirectory.endsWith('/') ? m.widgets.widgetsDirectory : m.widgets.widgetsDirectory + '/';
        const safe = track.id.replace(/[^A-Za-z0-9_-]/g, '_');
        const dest = `${dir}art-${safe}.jpg`;
        const res = await m.fs.downloadAsync(smallThumb(track.thumb!), dest);
        if (cancelled || res.status !== 200) return;
        const old = artFor.current.path;
        artFor.current = { id: track.id, path: dest };
        push(dest);
        if (old && old !== dest) m.fs.deleteAsync(old, { idempotent: true }).catch(() => {});
      } catch {}
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [track.id, track.title, track.artist, track.thumb, isPlaying]);

  return null;
}

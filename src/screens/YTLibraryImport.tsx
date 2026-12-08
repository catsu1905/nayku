// Nayku: "Sign in to YouTube Music and import all playlists" (opened from the Import page).
// Steps: 1) the user signs in on Google's own page inside a WebView, 2) the app lists their library playlists
// (private ones and Liked Music too, read by src/music/ytLibraryBridge.ts inside the signed-in page),
// 3) the user picks which ones, 4) each one becomes a local playlist, songs in the same order (up to 1000 each).
// The WebView keeps its YouTube sign-in (iOS web storage of the app) so a later import does not ask again;
// "Sign out" clears it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { useT } from '../i18n';
import { log } from '../data/applog';
import { addToPlaylist, createPlaylist, setPlaylistDescription } from '../data/db';
import { toTrack } from '../music/lazy';
import { BRIDGE_JS, LOGIN_URL, WEB_UA, listPlaylistsJS, songsJS, type BridgeMessage, type LibPlaylist, type LibSong } from '../music/ytLibraryBridge';

type Phase =
  | { p: 'login' }
  | { p: 'listing' }
  | { p: 'pick'; playlists: LibPlaylist[] }
  | { p: 'importing'; done: number; total: number; current: string }
  | { p: 'done'; playlists: number; songs: number; failed: string[] }
  | { p: 'error'; msg: string };

const SONGS_TIMEOUT = 120_000;
// react-native-webview's class typings clash with React 19's types (props resolve to never); the component itself is fine
const WebView = RNWebView as unknown as React.ComponentType<any>;
type WebViewHandle = { injectJavaScript: (js: string) => void };

export function YTLibraryImport({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { theme } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { text, textSecondary, accent, onAccent, border, surface } = theme.colors;
  const bg = theme.background.color;
  const web = useRef<WebViewHandle>(null);
  const [phase, setPhase] = useState<Phase>({ p: 'login' });
  const [loggedIn, setLoggedIn] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [webKey, setWebKey] = useState(0); // bump to reload the WebView (after signing out)
  const waiting = useRef(new Map<string, { resolve: (s: LibSong[]) => void; reject: (e: Error) => void }>());
  const closed = useRef(false);

  useEffect(() => {
    if (!visible) return;
    closed.current = false;
    setPhase({ p: 'login' });
    return () => {
      closed.current = true;
    };
  }, [visible]);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    let m: BridgeMessage;
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (m.type === 'ready') {
      setLoggedIn(m.loggedIn);
    } else if (m.type === 'playlists') {
      log('music', `yt library: ${m.playlists.length} playlists`);
      setSelected(new Set(m.playlists.map((p) => p.id)));
      setPhase({ p: 'pick', playlists: m.playlists });
    } else if (m.type === 'songs') {
      waiting.current.get(m.id)?.resolve(m.songs);
      waiting.current.delete(m.id);
    } else if (m.type === 'error') {
      log('error', `yt library: ${m.id ?? 'list'}: ${m.msg}`);
      if (m.id) {
        waiting.current.get(m.id)?.reject(new Error(m.msg));
        waiting.current.delete(m.id);
      } else {
        setPhase({ p: 'error', msg: m.msg });
      }
    }
  }, []);

  const fetchSongs = (id: string) =>
    new Promise<LibSong[]>((resolve, reject) => {
      waiting.current.set(id, { resolve, reject });
      web.current?.injectJavaScript(songsJS(id));
      setTimeout(() => {
        if (!waiting.current.has(id)) return;
        waiting.current.delete(id);
        reject(new Error('timed out'));
      }, SONGS_TIMEOUT);
    });

  const list = () => {
    setPhase({ p: 'listing' });
    web.current?.injectJavaScript(listPlaylistsJS);
  };

  const runImport = async (playlists: LibPlaylist[]) => {
    const chosen = playlists.filter((p) => selected.has(p.id));
    let songsTotal = 0;
    let made = 0;
    const failed: string[] = [];
    for (let i = 0; i < chosen.length; i++) {
      if (closed.current) return;
      const pl = chosen[i];
      setPhase({ p: 'importing', done: i, total: chosen.length, current: pl.title });
      try {
        const songs = await fetchSongs(pl.id);
        if (!songs.length) continue;
        const id = createPlaylist(pl.title);
        setPlaylistDescription(id, t('import.descYT'));
        songs.forEach((s) => addToPlaylist(id, toTrack(s)));
        songsTotal += songs.length;
        made++;
        log('music', `yt library import: "${pl.title}" ${songs.length} songs`);
      } catch (e) {
        failed.push(pl.title);
        log('error', `yt library import "${pl.title}": ${String(e)}`);
      }
    }
    if (!closed.current) setPhase({ p: 'done', playlists: made, songs: songsTotal, failed });
  };

  const signOut = () => {
    // Google's sign-out page clears the session cookies of this WebView, then the login page loads again
    setLoggedIn(false);
    setPhase({ p: 'login' });
    web.current?.injectJavaScript("location.href = 'https://accounts.google.com/Logout?continue=' + encodeURIComponent('" + LOGIN_URL + "'); true;");
    setTimeout(() => setWebKey((k) => k + 1), 4000);
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const Button = ({ label, onPress, disabled, ghost }: { label: string; onPress: () => void; disabled?: boolean; ghost?: boolean }) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: ghost ? 'transparent' : accent, borderColor: ghost ? border : accent, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
      ]}
    >
      <Text style={{ color: ghost ? text : onAccent, fontWeight: '800', fontSize: 15 }}>{label}</Text>
    </Pressable>
  );

  const showWeb = phase.p === 'login';
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: bg }}>
        {/* Header */}
        <View style={[styles.header, { borderColor: border, paddingTop: 12 }]}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ color: accent, fontSize: 16, fontWeight: '700' }}>Close</Text>
          </Pressable>
          <Text style={{ color: text, fontSize: 16, fontWeight: '800' }}>YouTube Music</Text>
          <Pressable onPress={signOut} hitSlop={10} disabled={!loggedIn}>
            <Text style={{ color: loggedIn ? textSecondary : 'transparent', fontSize: 14 }}>Sign out</Text>
          </Pressable>
        </View>

        {/* The signed-in page stays mounted the whole time: the import runs inside it */}
        <View style={showWeb ? { flex: 1 } : styles.hiddenWeb} pointerEvents={showWeb ? 'auto' : 'none'}>
          <WebView
            key={webKey}
            ref={web}
            source={{ uri: LOGIN_URL }}
            userAgent={WEB_UA}
            injectedJavaScript={BRIDGE_JS}
            onMessage={onMessage}
            onLoadStart={() => setLoggedIn(false)}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            setSupportMultipleWindows={false}
            style={{ flex: 1, backgroundColor: '#FFFFFF' }}
          />
        </View>

        {showWeb && (
          <View style={[styles.footer, { borderColor: border, paddingBottom: insets.bottom + 12, backgroundColor: surface }]}>
            <Text style={{ color: textSecondary, fontSize: 13, lineHeight: 18 }}>
              {loggedIn
                ? 'Signed in. Nayku reads your playlists from this page; your password never reaches the app.'
                : 'Sign in with your Google account on the page above. Nayku never sees your password.'}
            </Text>
            <Button label="Get my playlists" onPress={list} disabled={!loggedIn} />
          </View>
        )}

        {phase.p === 'listing' && (
          <View style={styles.center}>
            <ActivityIndicator color={accent} />
            <Text style={{ color: textSecondary, marginTop: 12 }}>Reading your library…</Text>
          </View>
        )}

        {phase.p === 'pick' && (
          <View style={{ flex: 1 }}>
            <View style={[styles.pickHead, { borderColor: border }]}>
              <Text style={{ color: text, fontWeight: '800', fontSize: 15 }}>
                {selected.size} of {phase.playlists.length} selected
              </Text>
              <Pressable
                hitSlop={8}
                onPress={() => setSelected(selected.size === phase.playlists.length ? new Set() : new Set(phase.playlists.map((p) => p.id)))}
              >
                <Text style={{ color: accent, fontWeight: '700' }}>{selected.size === phase.playlists.length ? 'Select none' : 'Select all'}</Text>
              </Pressable>
            </View>
            <FlatList
              data={phase.playlists}
              keyExtractor={(p) => p.id}
              renderItem={({ item }) => {
                const on = selected.has(item.id);
                return (
                  <Pressable onPress={() => toggle(item.id)} style={[styles.row, { borderColor: border }]}>
                    {item.thumb ? (
                      <Image source={{ uri: item.thumb }} style={styles.thumb} />
                    ) : (
                      <View style={[styles.thumb, { backgroundColor: border, alignItems: 'center', justifyContent: 'center' }]}>
                        <Ionicons name={item.id === 'LM' ? 'heart' : 'musical-notes'} size={20} color={textSecondary} />
                      </View>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: text, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{item.title}</Text>
                      {!!item.subtitle && <Text style={{ color: textSecondary, fontSize: 13 }} numberOfLines={1}>{item.subtitle}</Text>}
                    </View>
                    <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? accent : textSecondary} />
                  </Pressable>
                );
              }}
            />
            <View style={[styles.footer, { borderColor: border, paddingBottom: insets.bottom + 12, backgroundColor: surface }]}>
              <Button label={`Import ${selected.size} playlist${selected.size === 1 ? '' : 's'}`} onPress={() => runImport(phase.playlists)} disabled={selected.size === 0} />
            </View>
          </View>
        )}

        {phase.p === 'importing' && (
          <View style={styles.center}>
            <ActivityIndicator color={accent} />
            <Text style={{ color: text, fontWeight: '800', fontSize: 16, marginTop: 14 }}>
              {phase.done + 1} / {phase.total}
            </Text>
            <Text style={{ color: textSecondary, marginTop: 6, paddingHorizontal: 24, textAlign: 'center' }} numberOfLines={2}>{phase.current}</Text>
            <View style={[styles.bar, { backgroundColor: border }]}>
              <View style={{ width: `${(phase.done / Math.max(1, phase.total)) * 100}%`, height: '100%', backgroundColor: accent }} />
            </View>
          </View>
        )}

        {phase.p === 'done' && (
          <View style={styles.center}>
            <Ionicons name="checkmark-circle" size={48} color={accent} />
            <Text style={{ color: text, fontWeight: '800', fontSize: 18, marginTop: 12 }}>
              {phase.playlists} playlists · {phase.songs} songs
            </Text>
            <Text style={{ color: textSecondary, marginTop: 6 }}>They are in your Library now.</Text>
            {phase.failed.length > 0 && (
              <Text style={{ color: '#E5484D', marginTop: 12, paddingHorizontal: 24, textAlign: 'center' }}>
                Could not read: {phase.failed.join(', ')}
              </Text>
            )}
            <View style={{ marginTop: 20, alignSelf: 'stretch', paddingHorizontal: 24 }}>
              <Button label="Done" onPress={onClose} />
            </View>
          </View>
        )}

        {phase.p === 'error' && (
          <View style={styles.center}>
            <Text style={{ color: '#E5484D', paddingHorizontal: 24, textAlign: 'center' }}>{phase.msg}</Text>
            <View style={{ marginTop: 20, alignSelf: 'stretch', paddingHorizontal: 24, gap: 10 }}>
              <Button label="Try again" onPress={list} />
              <Button label="Back to sign-in page" ghost onPress={() => setPhase({ p: 'login' })} />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  button: { paddingVertical: 13, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  hiddenWeb: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pickHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  thumb: { width: 48, height: 48, borderRadius: 8 },
  bar: { width: '70%', height: 8, borderRadius: 4, marginTop: 16, overflow: 'hidden' },
});

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GlassScroll } from '../components/glass/scrollContext';
import { FadeBottom } from '../components/FadeBottom';
import { ActivityIndicator, PixelRatio, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeProvider';
import { usePlayerPick } from '../player/PlayerProvider';
import { useContentInsets } from '../components/FloatingDock';
import { SmartImage } from '../components/Cover';
import { useSongMenu } from '../components/useSongMenu';
import { ArtistPage as ArtistNavPage, useNav } from '../nav/Nav';
import { useAnimatedBack, useEntered } from '../nav/SwipeBack';
import { useT } from '../i18n';
import { musicSupported, toTrack, ytmusic } from '../music/lazy';
import type { ArtistPage, Card } from '../music/ytmusic';
import { isSaved, PlayContext, setSaved, useDbVersion } from '../data/db';
import { useScreenSize } from '../components/ScreenSize';
import Animated from 'react-native-reanimated';
import { StretchyBg, useStretchScroll } from '../components/Stretchy';
import { useActionSheet } from '../components/ActionSheet';
import { openComposer } from '../components/PostComposer';
import { squareRadius } from '../components/Glass';
import { Tap } from '../components/Tap';

const PAD = 16;
const HERO_H = 340;
const CARD = 140;

// Trang nghệ sĩ đã tải: mở lại trong cùng phiên thì hiện ngay
const pageCache = new Map<string, ArtistPage>();

// Trang nghệ sĩ: ảnh lớn + tên, nút Theo dõi (lưu vào Thư viện), phát / trộn bài,
// bài hát nổi bật, rồi các kệ Album, Đĩa đơn, Video, Nghệ sĩ tương tự lấy từ YouTube Music
export function ArtistScreen({ page }: { page: ArtistNavPage }) {
  const BACK_R = squareRadius(38); // computed while rendering so Theme Studio → Button shape applies
  const PLAY_R = squareRadius(56);
  const { theme } = useTheme();
  const t = useT();
  const pad = useContentInsets();
  const { width } = useScreenSize();
  const { push, pop } = useNav();
  const sheet = useActionSheet();
  const openMore = () =>
    sheet.openActions({ title: page.name, subtitle: t('kind.artist'), thumb: page.thumb, round: true }, [
      {
        label: t('sheet.postToProfile'),
        icon: 'create-outline',
        run: () => {
          setTimeout(() => openComposer({ kind: 'artist', id: page.id, title: page.name, subtitle: '', thumb: page.thumb, source: 'yt' }), 250);
        },
      },
      {
        label: t('sheet.share'),
        icon: 'share-outline',
        run: () => void Share.share({ message: `${page.name}\nhttps://music.youtube.com/channel/${page.id}` }).catch(() => {}),
      },
    ]);
  const goBack = useAnimatedBack() ?? pop;
  // Trượt vào xong mới dựng các kệ album / video (nhiều ảnh) để hiệu ứng mở trang không bị khựng
  const entered = useEntered();
  const { track, playTrack, shuffle, toggleShuffle } = usePlayerPick('track', 'playTrack', 'shuffle', 'toggleShuffle');
  const songMenu = useSongMenu();
  const dbv = useDbVersion();
  const { text, textSecondary, accent, accentText, onAccent, surface, border } = theme.colors;
  const { scrollY, onScroll } = useStretchScroll();

  const [data, setData] = useState<ArtistPage | null>(pageCache.get(page.id) ?? null);
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>(data ? 'done' : 'loading');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!musicSupported) return setStatus('error');
    let dead = false;
    if (!pageCache.has(page.id)) setStatus('loading');
    ytmusic()
      .getArtist(page.id)
      .then((a) => {
        if (dead) return;
        pageCache.set(page.id, a);
        setData(a);
        setStatus('done');
      })
      .catch((e) => {
        console.warn('[artist]', e);
        if (!dead && !pageCache.has(page.id)) setStatus('error');
      });
    return () => {
      dead = true;
    };
  }, [page.id, retry]);

  const name = data?.name || page.name;
  const thumb = data?.thumb || page.thumb;
  const following = useMemo(() => isSaved('artist', page.id), [page.id, dbv]);
  const toggleFollow = () => setSaved({ kind: 'artist', id: page.id, title: name, subtitle: '', thumb }, !following);

  const songs = useMemo(() => (data?.songs ?? []).map(toTrack), [data]);
  const ctx: PlayContext = { kind: 'artist', id: page.id, title: name, thumb };
  const playAll = useCallback(
    (shuffled: boolean) => {
      if (!songs.length) return;
      if (shuffled !== shuffle) toggleShuffle();
      playTrack(shuffled ? songs[Math.floor(Math.random() * songs.length)] : songs[0], songs, ctx);
    },
    [songs, shuffle, toggleShuffle, playTrack, ctx]
  );

  const openCard = (c: Card) => {
    if (c.kind === 'album' || c.kind === 'playlist') push({ type: 'collection', source: 'yt', kind: c.kind, id: c.id, title: c.title, thumb: c.thumb });
    else if (c.kind === 'artist') push({ type: 'artist', id: c.id, name: c.title, thumb: c.thumb });
    else if (c.song) playTrack(toTrack(c.song), [toTrack(c.song)]);
  };

  // Cuối ảnh lớn mờ dần vào màu nền (nền ảnh/video thì mờ hẳn để lộ nền chung)
  const imgSize = Math.round(Math.max(width, HERO_H) * PixelRatio.get());

  return (
    <View style={StyleSheet.absoluteFill}>
      <GlassScroll y={scrollY}>
      <Animated.ScrollView showsVerticalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: pad.bottom + pad.endPadding }}>
        {/* Ảnh lớn của nghệ sĩ, tên đè lên phần dưới ảnh */}
        <View style={{ height: HERO_H }}>
          {/* Ảnh + lớp mờ: giãn ra khi kéo quá đầu trang */}
          <StretchyBg scrollY={scrollY} height={HERO_H}>
            <FadeBottom from={0.5}>
            {thumb ? (
              <SmartImage url={thumb} size={imgSize} style={StyleSheet.absoluteFill} />
            ) : (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: surface, alignItems: 'center', justifyContent: 'center' }]}>
                <Ionicons name="person" size={96} color={textSecondary} />
              </View>
            )}
            <LinearGradient colors={['rgba(0,0,0,0.25)', 'rgba(0,0,0,0)']} locations={[0, 0.45]} style={StyleSheet.absoluteFill} />
            </FadeBottom>
          </StretchyBg>
          <Tap kind="button" radius={BACK_R} onPress={goBack} hitSlop={10} style={[styles.back, { borderRadius: BACK_R, top: pad.top + 8, left: PAD }]}>
            <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          </Tap>
          {/* Tuỳ chọn nghệ sĩ: đăng lên hồ sơ, chia sẻ link */}
          <Tap kind="button" radius={BACK_R} onPress={openMore} hitSlop={10} style={[styles.back, { borderRadius: BACK_R, top: pad.top + 8, right: PAD }]}>
            <Ionicons name="ellipsis-horizontal" size={20} color="#FFFFFF" />
          </Tap>
          <Text numberOfLines={2} style={[styles.name, { color: text }]}>{name}</Text>
        </View>

        <View style={{ paddingHorizontal: PAD }}>
          {/* Theo dõi, trộn bài, phát */}
          <View style={styles.actions}>
            <Tap kind="button" radius={16} haptic="light" onPress={toggleFollow} style={[styles.follow, { borderColor: following ? accent : border, backgroundColor: following ? accent + '22' : 'transparent' }]}>
              <Text style={{ color: following ? accentText : text, fontWeight: '700', fontSize: 13 }}>{t(following ? 'artist.following' : 'artist.follow')}</Text>
            </Tap>
            <View style={{ flex: 1 }} />
            <Tap kind="button" radius={16} haptic="select" onPress={() => playAll(true)} hitSlop={8} disabled={!songs.length}>
              <Ionicons name="shuffle" size={28} color={shuffle ? accentText : textSecondary} />
            </Tap>
            <Tap kind="button" radius={PLAY_R} haptic="light" onPress={() => playAll(false)} disabled={!songs.length} style={[styles.play, { borderRadius: PLAY_R, backgroundColor: accent, opacity: songs.length ? 1 : 0.4 }]}>
              <Ionicons name="play" size={28} color={onAccent} style={{ marginLeft: 3 }} />
            </Tap>
          </View>

          {status === 'loading' && <ActivityIndicator color={accentText} style={{ marginTop: 24 }} />}
          {status === 'error' && (
            <Tap kind="button" radius={12} onPress={() => setRetry((r) => r + 1)} style={{ marginTop: 24, alignItems: 'center' }}>
              <Text style={{ color: textSecondary }}>{t('common.loadFailed')}</Text>
            </Tap>
          )}

          {/* Bài hát nổi bật */}
          {songs.length > 0 && <Text style={[styles.section, { color: text }]}>{t('artist.topSongs')}</Text>}
          {songs.map((s, i) => (
            <Tap kind="row" radius={12} key={s.id} onPress={() => playTrack(s, songs, ctx)} onLongPress={() => songMenu(s)} style={styles.row}>
              <Text style={{ width: 22, color: textSecondary, fontSize: 15, textAlign: 'center' }}>{i + 1}</Text>
              {s.thumb ? (
                <SmartImage url={s.thumb} size={156} style={[styles.thumb, { backgroundColor: surface }]} />
              ) : (
                <View style={[styles.thumb, { backgroundColor: surface }]} />
              )}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: s.id === track.id ? accentText : text, fontSize: 16, fontWeight: '600' }}>{s.title}</Text>
                <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 13, marginTop: 2 }}>{s.album || s.artist}</Text>
              </View>
              <Tap kind="button" radius={12} onPress={() => songMenu(s)} hitSlop={10}>
                <Ionicons name="ellipsis-horizontal" size={20} color={textSecondary} />
              </Tap>
            </Tap>
          ))}
        </View>

        {/* Album, Đĩa đơn, Video, Nghệ sĩ tương tự... */}
        {(entered ? data?.shelves ?? [] : []).map((shelf, si) => (
          <View key={`${si}:${shelf.title}`}>
            <Text style={[styles.section, { color: text, paddingHorizontal: PAD }]}>{shelf.title}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: PAD }}>
              {shelf.cards.map((c) => {
                const round = c.kind === 'artist';
                return (
                  <Tap kind="card" radius={8} key={`${c.kind}:${c.id}`} onPress={() => openCard(c)} style={{ width: CARD }}>
                    {c.thumb ? (
                      <SmartImage url={c.thumb} size={Math.round(CARD * PixelRatio.get())} style={{ width: CARD, height: CARD, borderRadius: round ? CARD / 2 : 8, backgroundColor: surface }} />
                    ) : (
                      <View style={{ width: CARD, height: CARD, borderRadius: round ? CARD / 2 : 8, backgroundColor: surface }} />
                    )}
                    <Text numberOfLines={1} style={{ color: text, fontSize: 14, fontWeight: '700', marginTop: 8, textAlign: round ? 'center' : 'left' }}>{c.title}</Text>
                    {!!c.subtitle && (
                      <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12, marginTop: 2, textAlign: round ? 'center' : 'left' }}>{c.subtitle}</Text>
                    )}
                  </Tap>
                );
              })}
            </ScrollView>
          </View>
        ))}
      </Animated.ScrollView>
      </GlassScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  back: {
    position: 'absolute', zIndex: 2, width: 38, height: 38,
    backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center',
  },
  name: { position: 'absolute', left: PAD, right: PAD, bottom: 12, fontSize: 38, fontWeight: '900' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 22, marginTop: 8, marginBottom: 4 },
  follow: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, borderWidth: 1 },
  play: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  section: { fontSize: 20, fontWeight: '800', marginTop: 22, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  thumb: { width: 52, height: 52, borderRadius: 4 },
});

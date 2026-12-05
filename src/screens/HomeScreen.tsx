import { useRenderProbe } from '../components/JankMonitor';
import { SplitPane } from '../components/SplitPane';
import { GlassFill, glassShadow, solidShadow, squareRadius } from '../components/Glass';
import { Tap } from '../components/Tap';
import { Stagger } from '../components/Stagger';
import { loadTrendingSummed, trendingId } from '../data/trending';
import { PostCard } from '../components/PostCard';
import { RoomsPanel } from '../components/RoomsPanel';
import { HOME_TAB_ORDER, HomeBento, HomeTabTiles } from '../components/HomeBento';
import { feedKey, useFeed } from '../components/FeedList';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, LayoutChangeEvent, Modal, PixelRatio, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, SharedValue, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { setDockCollapsed, useDockCollapse } from '../components/dockCollapse';
import { onHomeReselect } from '../nav/homeEvents';
import { log } from '../data/applog';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useContentInsets } from '../components/FloatingDock';
import { usePlayerPick } from '../player/PlayerProvider';
import { useSongMenu } from '../components/useSongMenu';
import { useNav } from '../nav/Nav';
import { musicSupported, toTrack, ytmusic } from '../music/lazy';
import type { Card, Shelf } from '../music/ytmusic';
import type { HomeSection, TrendingRange, TrendingRegion } from '../theme/types';
import type { Track } from '../data/mock';
import { useT } from '../i18n';
import { SmartImage } from '../components/Cover';
import { checkNetwork, useOffline } from '../data/net';
import { cacheGet, cacheSet, createPlaylist, getDownloadedTracks, getPlaylists, getRecent, getTopArtists, RecentItem, useDbVersion } from '../data/db';
import { useDisplayFont } from '../theme/fonts';
import { scheduleOnRN } from 'react-native-worklets';
import { popEdge, popInner, popMode, popRow, popThumb } from '../theme/pop';

const PAD = 16;
type ScrollViewRef = React.ComponentRef<typeof ScrollView>;
const CARD = 148;


// ---------------------------------------------------------------------------
// Dữ liệu từ YouTube Music: tải một lần, dùng lại 30 phút (đổi tab qua lại không tải lại)
// ---------------------------------------------------------------------------
const TTL = 30 * 60 * 1000;
const remote = new Map<string, { at: number; p: Promise<any> }>();
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = remote.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = load();
  p.catch(() => remote.delete(key));
  remote.set(key, { at: Date.now(), p });
  return p;
}
const charts = (region: TrendingRegion) => once(`charts:${region}`, () => ytmusic().getChartShelves(region));
const homeFeed = () => once('home', () => ytmusic().getHomeShelves());
const explore = () => once('explore', () => ytmusic().getExploreShelves());

// Dùng chung cho các khối tải qua mạng.
// Có bản đã lưu trong máy thì hiện ngay (như Spotify), rồi tải bản mới chạy ngầm khi bản lưu đã cũ hơn `fresh`.
// Tải lỗi mà đang có bản lưu thì cứ giữ bản lưu, không báo lỗi.
function useRemote<T>(key: string, load: () => Promise<T>, enabled = true, fresh = 60 * 60 * 1000) {
  const [state, setState] = useState<{ status: 'loading' | 'done' | 'error'; data?: T }>(() => {
    const disk = cacheGet<T>(`home:${key}`);
    return disk ? { status: 'done', data: disk.value } : { status: 'loading' };
  });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const disk = cacheGet<T>(`home:${key}`);
    if (disk) setState({ status: 'done', data: disk.value });
    if (!musicSupported) return setState((s) => (s.data ? s : { status: 'error' }));
    if (disk && Date.now() - disk.at < fresh && retry === 0) return; // bản lưu còn mới: không cần tải
    let dead = false;
    if (!disk) setState({ status: 'loading' });
    const run = () =>
      load()
        .then((data) => {
          if (data != null) cacheSet(`home:${key}`, data);
          if (!dead) setState({ status: 'done', data });
        })
        .catch((e) => {
          console.warn(`[home:${key}]`, e);
          if (!dead) setState((s) => (s.data ? s : { status: 'error' }));
        });
    // Đã có bản lưu (dù cũ) thì chờ 4 giây rồi mới cập nhật ngầm, để lúc vừa mở app không có việc nặng nào làm dock bị đơ.
    // Chưa có gì để hiện thì tải ngay.
    const timer = disk && retry === 0 ? setTimeout(run, 4000) : (run(), null);
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, retry, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, retry: () => setRetry((r) => r + 1) };
}

// Trending: tìm playlist bảng xếp hạng hợp với khoảng thời gian trên trang Charts của YouTube Music
const RANGE_MATCH: Record<TrendingRange, RegExp> = {
  week: /week|tuần|weekly/i,
  month: /month|tháng|monthly/i,
  year: /year|năm|yearly|20\d\d/i,
};
type TrendingData = { title: string; playlistId?: string; songs: Track[]; gathering?: { have: number; need: number } };
async function loadTrending(range: TrendingRange, region: TrendingRegion): Promise<TrendingData | null> {
  if (range !== 'week') {
    const r = await loadTrendingSummed(range, region);
    return r && { title: '', playlistId: trendingId(region, range), ...r };
  }
  // Tuần: ưu tiên bảng "Top songs" của YouTube Charts server đã lưu; chưa có thì lấy từ trang Charts của YouTube Music
  try {
    const r = await loadTrendingSummed('week', region);
    if (r?.songs.length) return { title: '', playlistId: trendingId(region, 'week'), songs: r.songs };
  } catch (e) {
    console.warn('[trending] week', e);
  }
  const shelves = await charts(region);
  const cards = shelves.flatMap((s) => s.cards.map((c) => ({ ...c, shelf: s.title })));
  const lists = cards.filter((c) => c.kind === 'playlist');
  // Chọn đúng bảng BÀI HÁT (trang Charts còn có Top video, Top live performances...): bài hát được cộng điểm, video / live bị trừ
  const score = (c: (typeof lists)[number]) => {
    const txt = `${c.title} ${c.subtitle} ${c.shelf}`;
    return (/songs?|bài hát/i.test(txt) ? 3 : 0) + (RANGE_MATCH[range].test(txt) ? 1 : 0) - (/video|live|performance|shorts?|trending/i.test(txt) ? 5 : 0);
  };
  const best = [...lists].sort((a, b) => score(b) - score(a))[0];
  const pick = best && score(best) > 0 ? best : lists.find((c) => !/video|live|performance/i.test(`${c.title} ${c.shelf}`));
  if (pick) {
    const col = await ytmusic().getCollection('playlist', pick.id);
    return { title: pick.title, playlistId: pick.id, songs: col.songs.slice(0, 50).map(toTrack) };
  }
  // Có trang hiện thẳng bài hát thay vì playlist
  if (range === 'week') {
    const songs = cards.filter((c) => c.song).map((c) => toTrack(c.song!));
    if (songs.length) return { title: '', songs }; // tên hiển thị lấy từ bộ chữ (home.topWeekSongs)
  }
  return null;
}

// ---------------------------------------------------------------------------
// Thành phần giao diện
// ---------------------------------------------------------------------------
// Bảng tin: bài đăng mới nhất của mọi người (cả người mình theo dõi lẫn chưa theo dõi), mới nhất trước.
// Thích / bình luận ngay trong bảng tin, bấm tên / avatar để mở hồ sơ người đó
// Home → Community (27/11, replaces the Feed box): what other people share, newest first (people you follow and
// people you don't). Like / comment right here, tap a name or avatar to open that profile.
// Portrait: a full list under the Home header, pull down to refresh, more posts load near the end.
type HomeTab = 'forYou' | 'community' | 'rooms';
let lastHomeTab: HomeTab = 'forYou'; // remembered while the app is open
const HOME_TABS: HomeTab[] = HOME_TAB_ORDER; // left to right as the tiles sit on screen

// Small copy of the For You / Community switch that fades in at the top once the full one has scrolled away, so the
// tab can be changed from anywhere in the list. y = scroll offset, end = where the full switch ends (both shared values)
function StickyTabPill({ y, end, top, value, onChange }: { y: SharedValue<number>; end: SharedValue<number>; top: number; value: HomeTab; onChange: (v: HomeTab) => void }) {
  const p = useSharedValue(0);
  // Touchable only while shown: a React state flipped once per crossing (pointerEvents as an animated prop is not
  // reliable on the new architecture, and an invisible pill would swallow taps on the posts under it)
  const [live, setLive] = useState(false);
  useAnimatedReaction(
    () => end.value > 0 && y.value > end.value,
    (on, prev) => {
      if (on === prev) return;
      p.value = withTiming(on ? 1 : 0, { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1) });
      scheduleOnRN(setLive, on);
    }
  );
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * -8 }] }));
  return (
    <Animated.View pointerEvents={live ? 'box-none' : 'none'} style={[{ position: 'absolute', left: 0, right: 0, top, alignItems: 'center' }, style]}>
      <HomeTabTiles compact value={value} onChange={onChange} />
    </Animated.View>
  );
}

function CommunityEmpty({ posts, error, refresh }: { posts: unknown[] | null; error: string | null; refresh: () => void }) {
  const { theme } = useTheme();
  const t = useT();
  const { textSecondary, accentText } = theme.colors;
  if (posts === null && !error) return <ActivityIndicator color={accentText} style={{ marginTop: 30 }} />;
  if (error)
    return (
      <Tap kind="button" radius={12} onPress={() => refresh()}>
        <Text style={{ color: textSecondary, marginTop: 20 }}>{t('community.loadFailed')}</Text>
        <Text style={{ color: textSecondary, fontSize: 12, marginTop: 4, opacity: 0.7 }}>{error}</Text>
      </Tap>
    );
  return <Text style={{ color: textSecondary, marginTop: 20 }}>{t('community.feedEmpty')}</Text>;
}

// Landscape: the right column shows the posts; the column scrolls on its own, a "more" button loads older posts
function CommunityInline() {
  const { theme } = useTheme();
  const t = useT();
  const { posts, error, more, refresh, loadMore } = useFeed(20);
  if (!posts?.length) return <CommunityEmpty posts={posts} error={error} refresh={() => refresh()} />;
  return (
    <>
      {posts.map((p, i) => (
        <PostCard key={feedKey(p)} post={p} showDivider={i < posts.length - 1} />
      ))}
      {more && (
        <Tap kind="button" radius={12} onPress={loadMore} style={{ alignSelf: 'center', paddingVertical: 16 }}>
          <Text style={{ color: theme.colors.accentText, fontWeight: '800' }}>{t('col.showAll')}</Text>
        </Tap>
      )}
    </>
  );
}

function SectionTitle({ title, right }: { title: string; right?: React.ReactNode }) {
  const { theme } = useTheme();
  const df = useDisplayFont();
  return (
    <View style={styles.sectionHead}>
      <Text style={[styles.sectionTitle, { color: theme.colors.text }, df]}>{title}</Text>
      {right}
    </View>
  );
}

function CoverCard({ title, subtitle, thumb, round, onPress, onLongPress, icon }: {
  title: string; subtitle?: string; thumb?: string; round?: boolean; icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void; onLongPress?: () => void;
}) {
  const { theme } = useTheme();
  // Pop: a card around the cover + title (outline + shadow); round (artist) items stay as they are
  const card = popMode.on && !round;
  const S = card ? CARD - 16 : CARD;
  const r = round ? CARD / 2 : card ? 10 : 8;
  return (
    <Tap kind="card" radius={card ? 16 : r} shadow={card ? 'fill' : 'none'} onPress={onPress} onLongPress={onLongPress} style={[{ width: CARD }, card && { padding: 8, borderRadius: 16 }, card && glassShadow(1)]}>
      {(p) => (
      <>
      {card && <GlassFill radius={16} solid={0.5} slab press={p} />}
      {thumb ? (
        // Xin ảnh đúng cỡ hiển thị thật trên màn hình (CARD × mật độ điểm ảnh, iPhone là ×3).
        // Ảnh bài hát lưu từ kết quả tìm kiếm chỉ có 120px nên phóng lên 148pt sẽ bị mờ
        <SmartImage
          url={thumb}
          size={Math.round(CARD * PixelRatio.get())}
          style={[{ width: S, height: S, borderRadius: r, backgroundColor: theme.colors.surface }, card && popThumb(r)]}
        />
      ) : (
        <View style={[{ width: S, height: S, borderRadius: r, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }, card && popThumb(r)]}>
          <Ionicons name={icon ?? 'musical-notes'} size={40} color={theme.colors.textSecondary} />
        </View>
      )}
      <Text numberOfLines={1} style={[styles.cardTitle, { color: theme.colors.text, textAlign: round ? 'center' : 'left' }]}>{title}</Text>
      {!!subtitle && (
        <Text numberOfLines={2} style={{ color: theme.colors.textSecondary, fontSize: 12, textAlign: round ? 'center' : 'left' }}>{subtitle}</Text>
      )}
      </>
      )}
    </Tap>
  );
}

function HRow({ children, scrollRef }: { children: React.ReactNode; scrollRef?: React.RefObject<ScrollViewRef | null> }) {
  return (
    <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[{ gap: 14, paddingHorizontal: PAD }, popMode.on && { paddingBottom: 10, paddingTop: 2 }]} style={{ marginHorizontal: -PAD }}>
      {children}
    </ScrollView>
  );
}

function Skeleton() {
  const { theme } = useTheme();
  return (
    <HRow>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: CARD }}>
          <View style={{ width: CARD, height: CARD, borderRadius: 8, backgroundColor: theme.colors.surface }} />
          <View style={{ width: CARD * 0.7, height: 12, borderRadius: 6, marginTop: 10, backgroundColor: theme.colors.surface }} />
        </View>
      ))}
    </HRow>
  );
}

function Failed({ onRetry, text }: { onRetry: () => void; text?: string }) {
  const { theme } = useTheme();
  const t = useT();
  const offline = useOffline();
  // tải lỗi: xem có phải do mất mạng không (mất mạng thì báo rõ, có mạng lại là tự tải lại được)
  useEffect(() => {
    checkNetwork();
  }, []);
  return (
    <Tap kind="button" radius={12} onPress={onRetry} style={{ paddingVertical: 10 }}>
      <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>{offline ? t('offline.section') : text ?? t('common.loadFailed')}</Text>
    </Tap>
  );
}

// Offline: mục "Nhạc đã tải" hiện đầu Home — bấm là phát ngay từ file trong máy
function Downloaded() {
  const { theme } = useTheme();
  const t = useT();
  useDbVersion();
  const { playTrack } = usePlayerPick('playTrack');
  const list = getDownloadedTracks(50);
  const { text, textSecondary, surface } = theme.colors;
  return (
    <View>
      <SectionTitle title={t('offline.downloaded')} />
      {list.length === 0 ? (
        <Text style={{ color: textSecondary, fontSize: 14, paddingVertical: 6 }}>{t('offline.none')}</Text>
      ) : (
        list.slice(0, 12).map((s) => (
          <Tap
            kind="row"
            radius={12}
            key={s.id}
            onPress={() => playTrack(s, list, { kind: 'mix', id: 'downloads', title: t('offline.downloaded') })}
            style={styles.rankRow}
          >
            <View style={[styles.rankThumb, { backgroundColor: surface, overflow: 'hidden' }]}>
              {s.thumb ? <SmartImage url={s.thumb} size={120} style={StyleSheet.absoluteFill} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: text, fontSize: 15, fontWeight: '600' }}>{s.title}</Text>
              <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 13, marginTop: 2 }}>{s.artist}</Text>
            </View>
            <Ionicons name="arrow-down-circle" size={18} color={theme.colors.accentText} />
          </Tap>
        ))
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Các khối
// ---------------------------------------------------------------------------
function MyPlaylists() {
  const { theme } = useTheme();
  const t = useT();
  const { push } = useNav();
  const dbv = useDbVersion();
  const lists = useMemo(() => getPlaylists().slice(0, 7), [dbv]);
  const chip = (key: string, title: string, onPress: () => void, cover: React.ReactNode) => (
    <Tap key={key} kind="card" radius={CHIP_R} shadow="fill" onPress={onPress} style={[styles.chip, glassShadow(0.8, theme.colors.glassTint !== 'dark')]}>
      {(p) => (
        <>
          <GlassFill radius={CHIP_R} solid={0.5} slab press={p} />
          {cover}
          <Text numberOfLines={2} style={[styles.chipTitle, { color: theme.colors.text }]}>{title}</Text>
        </>
      )}
    </Tap>
  );
  const iconCover = (name: keyof typeof Ionicons.glyphMap, bg: string, fg = '#FFFFFF') => (
    <View style={[styles.chipCover, { backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }]}>
      <Ionicons name={name} size={22} color={fg} />
    </View>
  );
  return (
    <View style={styles.grid}>
      {chip('liked', t('home.liked'), () => push({ type: 'collection', source: 'liked', kind: 'playlist', id: 'liked', title: t('home.liked') }), iconCover('heart', '#5B3CC4'))}
      {lists.map((p) =>
        chip(
          p.id,
          p.title,
          () => push({ type: 'collection', source: 'local', kind: 'playlist', id: p.id, title: p.title, thumb: p.thumb }),
          p.thumb ? <Image source={{ uri: p.thumb }} style={styles.chipCover} /> : iconCover('musical-notes', theme.colors.skeleton, theme.colors.textSecondary)
        )
      )}
      {lists.length < 7 &&
        chip(
          'new',
          t('home.createPlaylist'),
          () => {
            const name = t('home.newPlaylistName', { n: getPlaylists().length + 1 });
            const id = createPlaylist(name);
            push({ type: 'collection', source: 'local', kind: 'playlist', id, title: name });
          },
          iconCover('add', theme.colors.accent, theme.colors.onAccent)
        )}
    </View>
  );
}

// Bấm một mục "vừa nghe" / gợi ý: mở trang hoặc phát ngay
function useOpenContext() {
  const t = useT();
  const { push } = useNav();
  const { playTrack } = usePlayerPick('playTrack');
  const startMix = (seed: Track, title: string) => {
    if (!musicSupported) return;
    // Phát bài gốc ngay, phần còn lại của mix nối vào khi tải xong
    ytmusic()
      .getUpNext(seed.id)
      .then((songs) => {
        const list = songs.map(toTrack);
        const first = list[0] ?? seed;
        playTrack(first, list.length ? list : [seed], { kind: 'mix', id: seed.id, title, thumb: seed.thumb });
      })
      .catch(() => playTrack(seed, [seed], { kind: 'mix', id: seed.id, title, thumb: seed.thumb }));
  };
  const open = (r: RecentItem) => {
    if (r.kind === 'search' && r.track) return playTrack(r.track);
    if (r.kind === 'liked') return push({ type: 'collection', source: 'liked', kind: 'playlist', id: 'liked', title: t('home.liked') });
    if (r.kind === 'local') return push({ type: 'collection', source: 'local', kind: 'playlist', id: r.id, title: r.title, thumb: r.thumb });
    if (r.kind === 'shared') return push({ type: 'collection', source: 'shared', kind: 'playlist', id: r.id, title: r.title, thumb: r.thumb });
    if (r.kind === 'album') return push({ type: 'collection', source: 'yt', kind: 'album', id: r.id, title: r.title, thumb: r.thumb });
    if (r.kind === 'chart' && r.id.startsWith('trending:')) return push({ type: 'collection', source: 'trending', kind: 'playlist', id: r.id, title: r.title });
    if (r.kind === 'chart' && r.id === 'chart') return; // danh sách cũ không mở lại được
    if (r.kind === 'playlist' || r.kind === 'chart') return push({ type: 'collection', source: 'yt', kind: 'playlist', id: r.id, title: r.title, thumb: r.thumb });
    if (r.kind === 'artist') return push({ type: 'artist', id: r.id, name: r.title, thumb: r.thumb });
    if (r.kind === 'mix') return startMix({ id: r.id, title: r.title, artist: '', color: '#2A2A2A', duration: 0, thumb: r.thumb }, r.title);
  };
  return { open, startMix };
}

// list: màn hình ngang — xếp dọc thành các ô giống "Playlist của tôi" thay vì hàng trượt ngang
// Danh sách ĐỨNG YÊN trong lúc dùng app: bấm một mục cũ (mục đó được đưa lên đầu trong dữ liệu) thì hàng không bị
// xếp lại, không bị giật về đầu nữa. Chỉ làm mới khi bấm nút ↻ cạnh tiêu đề, hoặc lần mở app sau.
// Có mục mới chưa hiện thì nút ↻ sáng màu nhấn
function Recent({ list }: { list?: boolean }) {
  const EDIT_R = squareRadius(38); // computed while rendering so Theme Studio → Button shape applies
  const { theme } = useTheme();
  const t = useT();
  const dbv = useDbVersion();
  const [ver, setVer] = useState(0);
  const items = useMemo(() => getRecent(12), [ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useMemo(() => getRecent(12), [dbv]);
  const sig = (l: RecentItem[]) => l.map((r) => `${r.kind}:${r.id}`).join('|');
  const stale = sig(latest) !== sig(items);
  // Chưa có mục nào thì hiện ngay khi có (không bắt bấm ↻ cho lần đầu)
  useEffect(() => {
    if (!items.length && latest.length) setVer((v) => v + 1);
  }, [latest]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowRef = useRef<ScrollViewRef>(null);
  const spin = useSharedValue(0);
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const reload = () => {
    spin.value = 0;
    spin.value = withTiming(1, { duration: 500 });
    setVer((v) => v + 1);
    rowRef.current?.scrollTo({ x: 0, animated: true });
  };
  const { open } = useOpenContext();
  const head = (
    <SectionTitle
      title={t('home.section.recent')}
      right={
        items.length ? (
          <Tap kind="button" radius={EDIT_R} shadow="fill" onPress={reload} hitSlop={10} style={[styles.editBtn, { borderRadius: EDIT_R }]}>
            {(p) => (
              <>
                <GlassFill radius={EDIT_R} solid={0.35} slab press={p} />
                <Animated.View style={spinStyle}>
                  <Ionicons name="refresh" size={20} color={theme.colors.text} />
                </Animated.View>
                {stale && <View style={[styles.staleDot, { backgroundColor: theme.colors.accent }]} />}
              </>
            )}
          </Tap>
        ) : undefined
      }
    />
  );
  if (!items.length) {
    return (
      <>
        {head}
        <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>{t('home.recentEmpty')}</Text>
      </>
    );
  }
  const label: Record<string, string> = {
    search: t('kind.song'), liked: t('kind.playlist'), local: t('kind.playlist'), shared: t('kind.playlist'), playlist: t('kind.playlist'),
    album: t('kind.album'), chart: t('kind.chart'), mix: t('kind.mix'), artist: t('kind.artist'),
  };
  // Màn hình ngang: ảnh bìa to, 2 cột, trải dọc xuống (giống lưới trong Thư viện)
  if (list) {
    return (
      <>
      {head}
      <View style={styles.grid}>
        {items.map((r) => (
          <Tap
            kind="card"
            radius={popMode.on ? 16 : 8}
            shadow={popMode.on ? 'fill' : 'none'}
            key={`${r.kind}:${r.id}`}
            onPress={() => open(r)}
            style={[styles.bigItem, popMode.on && { padding: 8, borderRadius: 16 }, popMode.on && glassShadow(1)]}
          >
            {(p) => (
            <>
            {popMode.on && <GlassFill radius={16} solid={0.5} slab press={p} />}
            {r.kind !== 'liked' && r.thumb ? (
              // Ảnh nét theo cỡ ô to (ảnh nhỏ của hàng trượt ngang phóng lên bị mờ)
              <SmartImage url={r.thumb} size={600} style={[styles.bigCover, popThumb(10), r.kind === 'artist' && { borderRadius: 999 }]} />
            ) : (
              <View style={[styles.bigCover, { backgroundColor: r.kind === 'liked' ? '#5B3CC4' : theme.colors.skeleton, alignItems: 'center', justifyContent: 'center' }, popThumb(10)]}>
                <Ionicons name={r.kind === 'liked' ? 'heart' : 'musical-notes'} size={44} color={r.kind === 'liked' ? '#FFFFFF' : theme.colors.textSecondary} />
              </View>
            )}
            <Text numberOfLines={1} style={{ color: theme.colors.text, fontSize: 15, fontWeight: '700', marginTop: 8 }}>{r.kind === 'liked' ? t('home.liked') : r.title}</Text>
            <Text numberOfLines={1} style={{ color: theme.colors.textSecondary, fontSize: 13, marginTop: 2 }}>
              {r.kind === 'search' ? r.track?.artist ?? label[r.kind] : label[r.kind]}
            </Text>
            </>
            )}
          </Tap>
        ))}
      </View>
      </>
    );
  }
  return (
    <>
    {head}
    <HRow scrollRef={rowRef}>
      {items.map((r) => (
        <CoverCard
          key={`${r.kind}:${r.id}`}
          title={r.kind === 'liked' ? t('home.liked') : r.title}
          subtitle={r.kind === 'search' ? `${label[r.kind]} • ${r.track?.artist ?? ''}` : label[r.kind]}
          thumb={r.thumb}
          icon={r.kind === 'liked' ? 'heart' : 'musical-notes'}
          onPress={() => open(r)}
        />
      ))}
    </HRow>
    </>
  );
}

const REGIONS: TrendingRegion[] = ['ZZ', 'VN', 'KR', 'US'];
const REGION_FLAG: Record<TrendingRegion, string> = { ZZ: '🌍', VN: '🇻🇳', KR: '🇰🇷', US: '🇺🇸' };
// search without accents / case: "viet" finds "Việt Nam"
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

// Small floating country picker under (or above) the Trending block. Opens / closes with a short scale + fade from
// the block's corner; tapping outside closes it. Only regions with a chart are listed (the chart data is collected
// for these on the server); the search box is ready for when more countries are added
function RegionPicker({ open, anchor, region, onPick, onClose }: {
  open: boolean;
  anchor: { x: number; y: number; w: number; h: number } | null;
  region: TrendingRegion;
  onPick: (r: TrendingRegion) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const t = useT();
  const win = useWindowDimensions();
  const [mounted, setMounted] = useState(open);
  const [q, setQ] = useState('');
  const p = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (open) {
      setMounted(true);
      setQ('');
    }
    const ease = Easing.bezier(0.23, 1, 0.32, 1);
    p.value = withTiming(open ? 1 : 0, { duration: open ? 180 : 130, easing: ease }, (done) => {
      if (done && !open) scheduleOnRN(setMounted, false);
    });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const W = 250;
  const LIST_H = 220;
  const above = !!anchor && anchor.y + anchor.h + 8 + 60 + LIST_H > win.height - 120; // too close to the bottom: open upwards
  const boxStyle = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: reduced ? [] : [{ scale: 0.92 + 0.08 * p.value }, { translateY: (above ? 6 : -6) * (1 - p.value) }],
  }));
  if (!mounted || !anchor) return null;
  const { text, textSecondary, surface, border, accent, onAccent } = theme.colors;
  const pop = popMode.on;
  const list = REGIONS.filter((k) => !q.trim() || fold(t(`home.region.${k}`)).includes(fold(q.trim())) || k.toLowerCase().includes(fold(q.trim())));
  const left = Math.min(Math.max(12, anchor.x), win.width - W - 12);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent supportedOrientations={['portrait', 'landscape-left', 'landscape-right']} onRequestClose={onClose}>
      {/* the whole screen behind the popup closes it — including the Trending block itself */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.cancel')} />
      <Animated.View
        style={[
          styles.regionPop,
          { left, width: W, backgroundColor: surface, transformOrigin: above ? 'left bottom' : 'left top' },
          above ? { bottom: win.height - anchor.y + 8 } : { top: anchor.y + anchor.h + 8 },
          pop ? [popEdge(true), { borderRadius: 16 }] : [{ borderColor: border, borderWidth: StyleSheet.hairlineWidth }, solidShadow(1.2, theme.colors.glassTint !== 'dark')],
          boxStyle,
        ]}
      >
        <View style={[styles.regionSearch, { borderColor: pop ? theme.colors.border : border, borderWidth: pop ? 2 : StyleSheet.hairlineWidth }]}>
          <Ionicons name="search" size={16} color={textSecondary} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={t('home.regionSearch')}
            placeholderTextColor={textSecondary}
            autoCorrect={false}
            style={{ flex: 1, color: text, fontSize: 15, paddingVertical: 8 }}
          />
        </View>
        <ScrollView style={{ maxHeight: LIST_H }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {list.map((k) => {
            const on = k === region;
            return (
              <Tap
                kind="row"
                radius={11}
                key={k}
                onPress={() => onPick(k)}
                haptic="select"
                style={[styles.regionRow, on && { backgroundColor: accent }, on && pop && { borderWidth: 2, borderColor: theme.colors.border }]}
              >
                <Text style={{ fontSize: 20 }}>{REGION_FLAG[k]}</Text>
                <Text style={{ flex: 1, color: on ? onAccent : text, fontSize: 15, fontWeight: on ? '800' : '600' }}>{t(`home.region.${k}`)}</Text>
                {on && <Ionicons name="checkmark" size={18} color={onAccent} />}
              </Tap>
            );
          })}
          {list.length === 0 && <Text style={{ color: textSecondary, fontSize: 13, padding: 12 }}>{t('home.regionNone')}</Text>}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

function Trending() {
  const { theme, setHome } = useTheme();
  const t = useT();
  const { track, playTrack } = usePlayerPick('track', 'playTrack');
  const songMenu = useSongMenu();
  const { push } = useNav();
  const range = theme.home.trendingRange;
  const region = theme.home.trendingRegion;
  const key = `trending:${region}:${range}`;
  const r = useRemote(key, () => once(key, () => loadTrending(range, region)), true, 6 * 60 * 60 * 1000);
  const { text, textSecondary, accent, accentText, surface, border } = theme.colors;
  const regionName = (k: TrendingRegion) => t(`home.region.${k}`);
  // Trending is a block like the chips (27/11): title + flag of the country it shows. Tapping it opens a small
  // country picker; tapping outside or on the block again closes it
  const [pickerOpen, setPickerOpen] = useState(false);
  const blockRef = useRef<React.ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const df = useDisplayFont();
  const pop = popMode.on;
  const togglePicker = () => {
    if (pickerOpen) return setPickerOpen(false);
    blockRef.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x, y, w, h });
      setPickerOpen(true);
    });
  };
  const trendingBlock = (
    <Tap
      ref={blockRef}
      kind="button"
      radius={16}
      shadow={pop ? 'self' : 'fill'}
      onPress={togglePicker}
      accessibilityLabel={`${t('home.section.trending')}, ${regionName(region)}`}
      style={[styles.trendBlock, pop ? [{ backgroundColor: surface }, popEdge(true)] : glassShadow(0.7, theme.colors.glassTint !== 'dark')]}
    >
      {(p) => (
        <>
          {!pop && <GlassFill radius={16} solid={0.45} slab press={p} />}
          <Text style={[styles.sectionTitle, { color: text, fontSize: 19 }, df]}>{t('home.section.trending')}</Text>
          <Text style={{ fontSize: 20 }}>{REGION_FLAG[region]}</Text>
          <Ionicons name={pickerOpen ? 'chevron-up' : 'chevron-down'} size={15} color={textSecondary} />
        </>
      )}
    </Tap>
  );

  const chips = (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {(['week', 'month', 'year'] as TrendingRange[]).map((k) => (
        <Tap key={k} kind="button" radius={14} shadow={k === range ? 'self' : 'none'} haptic="select" onPress={() => setHome({ trendingRange: k })} style={[styles.pill, { backgroundColor: k === range ? accent : surface }, popEdge(k === range)]}>
          <Text style={{ color: k === range ? theme.colors.onAccent : text, fontSize: 12, fontWeight: '700' }}>{t(`home.range.${k}`)}</Text>
        </Tap>
      ))}
    </View>
  );

  const data = r.data;
  const chartTitle = data ? data.title || t(range === 'month' ? 'home.topMonthSongs' : range === 'year' ? 'home.topYearSongs' : 'home.topWeekSongs') : '';
  const ctx = data ? { kind: 'chart' as const, id: data.playlistId ?? 'chart', title: chartTitle } : null;
  return (
    <View>
      <View style={styles.trendHead}>
        {trendingBlock}
        {chips}
      </View>
      <RegionPicker
        open={pickerOpen}
        anchor={anchor}
        region={region}
        onPick={(k) => {
          setHome({ trendingRegion: k });
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
      />
      {r.status === 'loading' &&
        // Khung chờ đúng hình dạng danh sách, đỡ trống trơn
        [0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={styles.rankRow}>
            <View style={{ width: 26 }} />
            <View style={[styles.rankThumb, { backgroundColor: surface }]} />
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ height: 12, width: '65%', borderRadius: 6, backgroundColor: surface }} />
              <View style={{ height: 10, width: '40%', borderRadius: 5, backgroundColor: surface }} />
            </View>
          </View>
        ))}
      {r.status === 'error' && <Failed onRetry={r.retry} />}
      {r.status === 'done' && !data && (
        <Text style={{ color: textSecondary, fontSize: 14 }}>
          {t('home.trendingNone', { range: t(range === 'month' ? 'home.rangeWord.month' : 'home.rangeWord.year'), region: regionName(region) })}
        </Text>
      )}
      {data && (
        <>
          <Text style={{ color: textSecondary, fontSize: 13, marginBottom: 6 }}>
            {range === 'week'
              ? t('home.trendingSource', { title: chartTitle, region: regionName(region) })
              : t('home.trendingSummed', { title: chartTitle, region: regionName(region) })}
            {data.gathering ? ` • ${t('home.trendingGathering', { have: data.gathering.have, need: data.gathering.need })}` : ''}
          </Text>
          {data.songs.slice(0, 10).map((s, i) => (
            <Stagger key={`${s.id}:${i}:${region}:${range}`} i={i}>
            {popMode.on ? (
              // Pop: three separate boxes in a row — rank, song, menu (Tyson 27/11). Playing song = accent song box
              <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 8, marginVertical: 4 }}>
                <View style={[styles.popBox, popInner(), { width: 44, borderRadius: squareRadius(44) }, i < 3 && { backgroundColor: accent }]}>
                  <Text style={{ color: i < 3 ? theme.colors.onAccent : text, fontSize: 17, fontWeight: '900' }}>{i + 1}</Text>
                </View>
                <Tap
                  kind="row"
                  radius={14}
                  testID={`trending-${i}`}
                  onPress={() => playTrack(s, data.songs, ctx!)}
                  onLongPress={() => songMenu(s)}
                  style={[styles.rankRow, popRow(s.id === track.id, accent), { flex: 1, marginVertical: 0 }]}
                >
                  {s.thumb ? <Image source={{ uri: s.thumb }} style={[styles.rankThumb, popThumb()]} /> : <View style={[styles.rankThumb, { backgroundColor: surface }, popThumb()]} />}
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: s.id === track.id ? theme.colors.onAccent : text, fontSize: 15, fontWeight: '800' }}>{s.title}</Text>
                    <Text numberOfLines={1} style={{ color: s.id === track.id ? theme.colors.onAccent : textSecondary, fontSize: 13 }}>{s.artist}</Text>
                  </View>
                </Tap>
                <Tap kind="button" radius={squareRadius(44)} onPress={() => songMenu(s)} hitSlop={6} style={[styles.popBox, popInner(), { width: 44, borderRadius: squareRadius(44) }]}>
                  <Ionicons name="ellipsis-horizontal" size={20} color={text} />
                </Tap>
              </View>
            ) : (
            <Tap
              kind="row"
              radius={12}
              testID={`trending-${i}`}
              onPress={() => playTrack(s, data.songs, ctx!)}
              onLongPress={() => songMenu(s)}
              style={styles.rankRow}
            >
              <Text style={{ width: 26, color: i < 3 ? accentText : textSecondary, fontSize: 16, fontWeight: '800', textAlign: 'center' }}>{i + 1}</Text>
              {s.thumb ? <Image source={{ uri: s.thumb }} style={styles.rankThumb} /> : <View style={[styles.rankThumb, { backgroundColor: surface }]} />}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: s.id === track.id ? accentText : text, fontSize: 15, fontWeight: '600' }}>{s.title}</Text>
                <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 13 }}>{s.artist}</Text>
              </View>
              <Tap kind="button" radius={12} onPress={() => songMenu(s)} hitSlop={12} style={{ paddingLeft: 6 }}>
                <Ionicons name="ellipsis-horizontal" size={20} color={textSecondary} />
              </Tap>
            </Tap>
            )}
            </Stagger>
          ))}
          {data.playlistId && (
            <Tap
              kind="button"
              radius={12}
              onPress={() =>
                push({ type: 'collection', source: data.playlistId!.startsWith('trending:') ? 'trending' : 'yt', kind: 'playlist', id: data.playlistId!, title: chartTitle })
              }
              style={{ paddingVertical: 8 }}
            >
              <Text style={{ color: textSecondary, fontSize: 14, fontWeight: '700' }}>{t('home.seeAll')}</Text>
            </Tap>
          )}
        </>
      )}
    </View>
  );
}

function Recommended() {
  const { theme } = useTheme();
  const t = useT();
  const dbv = useDbVersion();
  const tops = useMemo(() => getTopArtists(30, 6), [dbv]);
  const { startMix } = useOpenContext();
  const { playTrack } = usePlayerPick('playTrack');
  // Chưa có lịch sử nghe: dùng gợi ý chung của YouTube Music
  const fallback = useRemote('home', homeFeed, tops.length === 0, 3 * 60 * 60 * 1000);

  if (tops.length) {
    return (
      <HRow>
        {tops.map((a) => (
          <CoverCard
            key={a.artist}
            title={t('home.mixTitle', { artist: a.artist.split(',')[0] })}
            subtitle={t('home.mixBecause', { artist: a.artist.split(',')[0] })}
            thumb={a.seed.thumb}
            onPress={() => startMix(a.seed, t('home.mixTitle', { artist: a.artist.split(',')[0] }))}
          />
        ))}
      </HRow>
    );
  }
  if (fallback.status === 'loading') return <Skeleton />;
  if (fallback.status === 'error') return <Failed onRetry={fallback.retry} />;
  const songs = (fallback.data as Shelf[] | undefined)?.flatMap((s) => s.cards).filter((c) => c.song).slice(0, 12) ?? [];
  if (!songs.length) return <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>{t('home.recommendEmpty')}</Text>;
  const list = songs.map((c) => toTrack(c.song!));
  return (
    <HRow>
      {songs.map((c, i) => (
        <CoverCard key={`${c.id}:${i}`} title={c.title} subtitle={c.subtitle} thumb={c.thumb} onPress={() => playTrack(list[i], list)} />
      ))}
    </HRow>
  );
}

function PlaylistPicks() {
  const { theme } = useTheme();
  const t = useT();
  const { push } = useNav();
  // Chưa có tài khoản nên chưa có playlist của người dùng khác: tạm lấy playlist nổi bật của YouTube Music
  const r = useRemote('picks', () => Promise.all([homeFeed().catch(() => []), explore().catch(() => [])]), true, 6 * 60 * 60 * 1000);
  const cards = useMemo(() => {
    const all = ((r.data ?? []) as Shelf[][]).flat().flatMap((s) => s.cards);
    const seen = new Set<string>();
    return all.filter((c: Card) => (c.kind === 'playlist' || c.kind === 'album') && !seen.has(c.id) && !!seen.add(c.id)).slice(0, 12);
  }, [r.data]);
  if (r.status === 'loading') return <Skeleton />;
  if (r.status === 'error') return <Failed onRetry={r.retry} />;
  if (!cards.length) return <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>{t('home.picksEmpty')}</Text>;
  return (
    <>
      <Text style={{ color: theme.colors.textSecondary, fontSize: 13, marginTop: -6, marginBottom: 10 }}>
        {t('home.picksNote')}
      </Text>
      <HRow>
        {cards.map((c) => (
          <CoverCard
            key={c.id}
            title={c.title}
            subtitle={c.subtitle}
            thumb={c.thumb}
            onPress={() => push({ type: 'collection', source: 'yt', kind: c.kind === 'album' ? 'album' : 'playlist', id: c.id, title: c.title, thumb: c.thumb })}
          />
        ))}
      </HRow>
    </>
  );
}

// ---------------------------------------------------------------------------
// Chỉnh Home: bật/tắt khối và đổi thứ tự
// ---------------------------------------------------------------------------
function EditHome({ onClose }: { onClose: () => void }) {
  const { theme, setHome } = useTheme();
  const t = useT();
  const { sections, hidden } = theme.home;
  const { text, textSecondary, accent, accentText, surface } = theme.colors;
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    setHome({ sections: next });
  };
  const toggle = (s: HomeSection, on: boolean) => setHome({ hidden: on ? hidden.filter((h) => h !== s) : [...hidden, s] });
  return (
    <View style={[styles.editBox, { backgroundColor: surface }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
        <Text style={{ flex: 1, color: text, fontSize: 17, fontWeight: '800' }}>{t('home.edit.title')}</Text>
        <Tap kind="button" radius={12} onPress={onClose} hitSlop={10}>
          <Text style={{ color: accentText, fontSize: 15, fontWeight: '700' }}>{t('common.done')}</Text>
        </Tap>
      </View>
      <Text style={{ color: textSecondary, fontSize: 13, marginBottom: 8 }}>{t('home.edit.hint')}</Text>
      {sections.map((s, i) => (
        <View key={s} style={styles.editRow}>
          <Switch value={!hidden.includes(s)} onValueChange={(v) => toggle(s, v)} trackColor={{ true: accent, false: theme.colors.switchOff }} />
          <Text style={{ flex: 1, color: text, fontSize: 15, fontWeight: '600' }}>{t(`home.section.${s}`)}</Text>
          <Tap kind="button" radius={12} onPress={() => move(i, -1)} hitSlop={8} disabled={i === 0} style={{ opacity: i === 0 ? 0.3 : 1 }}>
            <Ionicons name="chevron-up" size={22} color={text} />
          </Tap>
          <Tap kind="button" radius={12} onPress={() => move(i, 1)} hitSlop={8} disabled={i === sections.length - 1} style={{ opacity: i === sections.length - 1 ? 0.3 : 1 }}>
            <Ionicons name="chevron-down" size={22} color={text} />
          </Tap>
        </View>
      ))}
    </View>
  );
}

function greetingKey() {
  const h = new Date().getHours();
  if (h < 11) return 'home.greet.morning' as const;
  if (h < 14) return 'home.greet.noon' as const;
  if (h < 18) return 'home.greet.afternoon' as const;
  return 'home.greet.evening' as const;
}

export function HomeScreen() {
  const df = useDisplayFont();
  const { theme, landscape } = useTheme();
  const t = useT();
  const pad = useContentInsets();
  const { push } = useNav();
  const [editing, setEditing] = useState(false);
  const [tab, setTabState] = useState<HomeTab>(lastHomeTab);
  const tabChanged = useRef(false); // false until the first tab change, so opening the app does not slide
  const tabDir = useRef<1 | -1>(1); // which way the last tab change went, so the new content slides in from that side
  const switchedAt = useRef(0); // when the tab last changed: only rows that mount right then slide in
  const setTab = (v: HomeTab) => {
    tabChanged.current = true;
    switchedAt.current = Date.now();
    tabDir.current = HOME_TABS.indexOf(v) >= HOME_TABS.indexOf(lastHomeTab) ? 1 : -1;
    lastHomeTab = v;
    setEditing(false);
    setTabState(v);
  };
  // dock Apple Music: cuộn xuống thì thu dock, cuộn lên thì mở lại
  const homeY = useSharedValue(0);
  const dockScroll = useAnimatedScrollHandler((e) => {
    homeY.value = e.contentOffset.y;
  });
  useDockCollapse(homeY);
  const tabsEnd = useSharedValue(0); // y where the full For You / Community switch ends, inside the scrolling content
  const listRef = useRef<any>(null); // the one portrait list (For You, Rooms and Community share it)
  // Another tab: the list goes back to the top, so the stored offset (and the small pill) reset too
  useEffect(() => {
    listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    homeY.value = 0;
  }, [tab, homeY]);
  // Home pressed again on the dock: scroll to the top and show the dock
  useEffect(
    () =>
      onHomeReselect(() => {
        log('ui', 'bấm Home lần nữa: cuộn về đầu');
        listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
        setDockCollapsed(false);
      }),
    []
  );
  const offline = useOffline();
  useRenderProbe('Home', { theme, landscape, t, pad, push, offline });
  // Xoay máy (dọc ⇄ ngang): bố cục Home đổi hẳn (một cột ⇄ hai cột) nên dựng lại từ đầu → trước đây các khối "nhảy" sang
  // chỗ mới. Giờ ngay sau khi xoay, từng khối nảy vào chỗ của mình, lần lượt cách nhau 45ms (~0,5 giây cả màn):
  // màn dọc trượt từ dưới lên, màn ngang cột trái trượt từ trái, cột phải từ phải. Mở app / đổi tab thì không chạy
  const prevLand = useRef(landscape);
  const rotatedAt = useRef(0);
  if (prevLand.current !== landscape) {
    prevLand.current = landscape;
    rotatedAt.current = Date.now();
  }
  const reducedMotion = useReducedMotion();
  const settling = !reducedMotion && Date.now() - rotatedAt.current < 900;
  // CHỈ trượt, không mờ dần: Liquid Glass của iOS không vẽ nếu được dựng lúc khung cha còn mờ (độ hiện ~0) và không tự vẽ lại
  // → bản trước dùng FadeIn… làm kính các ô ở Home mất hẳn sau khi xoay (ảnh 20/11 12:30)
  const enter = (i: number, from: 'up' | 'left' | 'right') => {
    if (!settling) return undefined;
    const dx = from === 'left' ? -60 : from === 'right' ? 60 : 0;
    const dy = from === 'up' ? 40 : 0;
    const delay = i * 45;
    return () => {
      'worklet';
      const cfg = { damping: 15, stiffness: 170, mass: 0.9 };
      return {
        initialValues: { transform: [{ translateX: dx }, { translateY: dy }] },
        animations: { transform: [{ translateX: withDelay(delay, withSpring(0, cfg)) }, { translateY: withDelay(delay, withSpring(0, cfg)) }] },
      };
    };
  };
  // Content under the bento when the tab changes: slides in from the side the tab sits on (slide only, no fade: the glass
  // theme does not draw a card built while its parent is transparent, see the note on `enter`). Reduced motion: plain fade.
  const switchEnter = () => {
    if (!tabChanged.current) return undefined;
    if (reducedMotion) return FadeIn.duration(160);
    const dx = tabDir.current * 48;
    return () => {
      'worklet';
      const ease = Easing.bezier(0.23, 1, 0.32, 1);
      return {
        initialValues: { transform: [{ translateX: dx }] },
        animations: { transform: [{ translateX: withTiming(0, { duration: 220, easing: ease }) }] },
      };
    };
  };
  // Offline: chỉ giữ các mục đọc được từ máy (playlist của mình, nghe gần đây), thêm "Nhạc đã tải" lên đầu
  const visible = theme.home.sections.filter((s) => !theme.home.hidden.includes(s) && (!offline || s === 'myPlaylists' || s === 'recent'));

  const render = (s: HomeSection) => {
    switch (s) {
      case 'myPlaylists':
        return <MyPlaylists />;
      case 'recent':
        return <Recent list={landscape} />;
      case 'trending':
        return <Trending />;
      case 'recommended':
        return (
          <>
            <SectionTitle title={t('home.section.recommended')} />
            <Recommended />
          </>
        );
      case 'playlistPicks':
        return (
          <>
            <SectionTitle title={t('home.section.playlistPicks')} />
            <PlaylistPicks />
          </>
        );
    }
  };

  const header = (from: 'up' | 'left') => (
    <>
      <Animated.View
        entering={enter(0, from)}
        style={{ marginBottom: 22 }}
        onLayout={(e) => {
          // portrait: the list's top padding comes before its header and is not counted in y; landscape has none
          tabsEnd.value = e.nativeEvent.layout.y + e.nativeEvent.layout.height + (landscape ? 0 : pad.top + 16);
        }}
      >
        <HomeBento
          greeting={t(greetingKey())}
          landscape={landscape}
          showTabs={!offline}
          tab={tab}
          onTab={setTab}
          onDonate={() => push({ type: 'support' })}
          onStats={() => push({ type: 'stats' })}
          onEdit={() => setEditing((v) => !v)}
          fontStyle={df}
        />
      </Animated.View>
      {editing && <EditHome onClose={() => setEditing(false)} />}
    </>
  );
  const community = tab === 'community' && !offline;
  const rooms = tab === 'rooms' && !offline;
  const blocks = (list: HomeSection[], from: 'up' | 'left' | 'right', first = 1) =>
    list.map((s, i) => (
      <Animated.View key={s} entering={enter(i + first, from)} style={{ marginTop: i === 0 ? 0 : 30 }}>
        {render(s)}
      </Animated.View>
    ));

  // Màn hình ngang: trái = lời chào + Playlist của tôi + Nghe gần đây (xếp dọc), phải = các mục còn lại. Mỗi bên cuộn riêng
  if (landscape) {
    const LEFT: HomeSection[] = ['myPlaylists', 'recent'];
    const leftList = visible.filter((s) => LEFT.includes(s));
    const rightList = visible.filter((s) => !LEFT.includes(s));
    return (
      <SplitPane
        noEnter
        ratio={0.46}
        left={
          <>
            {header('left')}
            {offline && <Downloaded />}
            {!community && !rooms && blocks(leftList, 'left')}
            {visible.length === 0 && <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>{t('home.allHidden')}</Text>}
          </>
        }
        right={<Animated.View key={tab} entering={switchEnter()} style={{ paddingTop: 4 }}>{community ? <CommunityInline /> : rooms ? <RoomsPanel /> : blocks(rightList, 'right', 0)}</Animated.View>}
      />
    );
  }

  // Small switch that appears at the top after scrolling past the full one (portrait, online only)
  const pill = offline ? null : (
    <StickyTabPill
      y={homeY}
      end={tabsEnd}
      top={pad.top + 6}
      value={tab}
      onChange={(v) => {
        log('ui', `bấm thanh tab dính: → ${v}`);
        setTab(v);
      }}
    />
  );

  // Portrait: ONE list for all three tabs, so the header (greeting + tab buttons) stays mounted and still while the tab
  // changes (05/12: Community used its own list, so the header was built again and slid in with it — the buttons glitched).
  // For You and Rooms sit under the header; Community's posts are the list's rows
  const rowEnter = (index: number) => (index < 6 && Date.now() - switchedAt.current < 400 ? switchEnter() : undefined);
  const body = community ? null : rooms ? (
    <Animated.View key="rooms" entering={switchEnter()}>
      <RoomsPanel />
    </Animated.View>
  ) : (
    <Animated.View key="forYou" entering={switchEnter()}>
      {offline && (
        <View style={{ marginBottom: 30 }}>
          <Downloaded />
        </View>
      )}
      {visible.map((s, i) => (
        <Animated.View key={s} entering={enter(i + 1, 'up')} style={{ marginTop: i === 0 ? 0 : 30 }}>
          {render(s)}
        </Animated.View>
      ))}
      {visible.length === 0 && <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>{t('home.allHidden')}</Text>}
    </Animated.View>
  );
  return (
    <View style={{ flex: 1 }}>
      <HomeList header={header('up')} body={body} community={community} onScroll={dockScroll} listRef={listRef} rowEnter={rowEnter} />
      {pill}
    </View>
  );
}

const CHIP_R = 16;
// Bảng chọn nổi: hiện từ 95% + mờ → rõ (không mọc từ 0), đường cong ease-out mạnh, 160ms
const popIn = () => {
  'worklet';
  const ease = Easing.bezier(0.23, 1, 0.32, 1);
  return {
    initialValues: { opacity: 0, transform: [{ scale: 0.95 }] },
    animations: { opacity: withTiming(1, { duration: 160, easing: ease }), transform: [{ scale: withTiming(1, { duration: 160, easing: ease }) }] },
  };
};

const styles = StyleSheet.create({
  greeting: { flex: 1, fontSize: 26, fontWeight: '800' },
  donateBtn: { height: 38, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  editBtn: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  editBox: { borderRadius: 12, padding: 14, marginBottom: 24 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  sectionTitle: { fontSize: 20, fontWeight: '800', flexShrink: 1 },
  // space-between + rowGap thay cho gap: 2 ô 48.8% luôn vừa một hàng ở mọi bề rộng (cột trái lúc ngang hẹp → trước đây rớt còn 1 cột)
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  bigItem: { width: '48.4%', marginBottom: 14 },
  bigCover: { width: '100%', aspectRatio: 1, borderRadius: 8 },
  // Ô playlist = tấm kính nhỏ (giống dock): ảnh bìa nằm lọt bên trong, cách mép kính 6px
  chip: { width: '48.8%', height: 62, borderRadius: CHIP_R, borderCurve: 'continuous', flexDirection: 'row', alignItems: 'center', padding: 6 },
  chipCover: { width: 50, height: 50, borderRadius: CHIP_R - 6, borderCurve: 'continuous', overflow: 'hidden' },
  chipTitle: { flex: 1, marginHorizontal: 10, fontSize: 13, fontWeight: '700' },
  cardTitle: { marginTop: 8, fontSize: 14, fontWeight: '700' },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  staleDot: { position: 'absolute', top: 6, right: 6, width: 7, height: 7, borderRadius: 4 },
  regionBox: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  regionList: { position: 'absolute', top: '100%', left: 0, marginTop: 6, minWidth: 190, borderRadius: 14, borderCurve: 'continuous', paddingVertical: 4, transformOrigin: 'left top' },
  regionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, height: 44, borderRadius: 11, marginTop: 4 },
  regionPop: { position: 'absolute', padding: 8, borderRadius: 16, borderCurve: 'continuous' },
  regionSearch: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 11, paddingHorizontal: 10 },
  trendHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: 10, columnGap: 8, marginBottom: 12 },
  trendBlock: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 10, paddingVertical: 8, borderRadius: 16 },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  rankThumb: { width: 46, height: 46, borderRadius: 4 },
  popBox: { alignItems: 'center', justifyContent: 'center' },
});

// Portrait Home list: the header (greeting + tab buttons) on top, then For You / Rooms (`body`), or Community's posts as
// rows. Posts load the first time Community opens and stay while other tabs show. Pull to refresh and older posts on
// Community only
function HomeList({
  header, body, community, onScroll, listRef, rowEnter,
}: {
  header: React.ReactNode;
  body: React.ReactNode;
  community: boolean;
  onScroll: ReturnType<typeof useAnimatedScrollHandler>;
  listRef?: React.Ref<any>;
  rowEnter: (index: number) => any;
}) {
  const { theme } = useTheme();
  const pad = useContentInsets();
  const { posts, error, refreshing, more, refresh, loadMore } = useFeed(20, community);
  const { accent, accentText } = theme.colors;
  const rows = community ? (posts ?? []) : [];
  return (
    <Animated.FlatList
      ref={listRef}
      data={rows}
      keyExtractor={feedKey}
      onScroll={onScroll}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      onEndReached={community ? loadMore : undefined}
      onEndReachedThreshold={0.6}
      refreshControl={community ? <RefreshControl refreshing={refreshing} onRefresh={() => refresh(true)} tintColor={accent} colors={[accent]} /> : undefined}
      contentContainerStyle={{ paddingTop: pad.top + 16, paddingBottom: pad.bottom + pad.endPadding, paddingLeft: pad.left + PAD, paddingRight: pad.right + PAD }}
      ListHeaderComponent={
        <>
          {header}
          {body}
        </>
      }
      ListEmptyComponent={community ? <CommunityEmpty posts={posts} error={error} refresh={() => refresh()} /> : undefined}
      ListFooterComponent={community && posts?.length && more ? <ActivityIndicator color={accentText} style={{ marginVertical: 16 }} /> : undefined}
      renderItem={({ item, index }) => (
        // only the first rows, and only right after the tab changed, slide in with the tab (never while scrolling)
        <Animated.View entering={rowEnter(index)}>
          <PostCard post={item} showDivider={index < rows.length - 1} />
        </Animated.View>
      )}
    />
  );
}

// Music room page (04/12): now-playing card with LIVE badge, listeners, chat, reactions and the host's queue.
// Host only controls the music. Chat / Queue / People are floating popups (RoomPopups).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { cancelAnimation, Easing, FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { useT } from '../i18n';
import { useNav } from '../nav/Nav';
import { useAnimatedBack } from '../nav/SwipeBack';
import { useContentInsets } from '../components/FloatingDock';
import { useActionSheet } from '../components/ActionSheet';
import { popMode, POP_ACCENTS } from '../theme/pop';
import { currentAccount } from '../data/auth';
import { endLive, hostControl, leaveRoom, onReaction, useRoom } from '../data/rooms';
import { usePlayerPick } from '../player/PlayerProvider';
import { useLyrics } from '../music/lyrics';
import { LyricsView } from '../components/LyricsView';
import { ReactButton } from '../components/ReactButton';
import { ReactionGlyph } from '../components/ReactIcons';
import { Avatar, CoverBox, PopButton, PopCard, RollingNumber, alpha } from '../components/PopKit';
import { ChatPanel, ChatPopup, PeoplePopup, QueuePopup } from '../components/RoomPopups';
import { squareRadius } from '../components/Glass';

const MAX_AVATARS = 5;
const MAX_QUEUE = 4;

const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// One emoji floating up and away, then removed by the parent
function FloatingEmoji({ emoji, x, onDone }: { emoji: string; x: number; onDone: () => void }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withTiming(1, { duration: reduced ? 500 : 1700, easing: Easing.out(Easing.quad) }));
    const id = setTimeout(onDone, reduced ? 520 : 1750);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => {
    const v = p.get();
    return {
      opacity: v < 0.7 ? 1 : 1 - (v - 0.7) / 0.3,
      transform: [{ translateY: reduced ? 0 : -v * 210 }, { translateX: reduced ? 0 : Math.sin(v * 7 + x) * 14 }, { scale: reduced ? 1 : 0.7 + 0.5 * Math.min(1, v * 4) }],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', bottom: 0, left: x }, style]}>
      <ReactionGlyph emoji={emoji} size={34} />
    </Animated.View>
  );
}

// Pulsing red dot of the LIVE badge
function LiveDot() {
  const reduced = useReducedMotion();
  const v = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    v.set(withRepeat(withTiming(0.25, { duration: 700 }), -1, true));
    return () => cancelAnimation(v);
  }, [reduced, v]);
  const style = useAnimatedStyle(() => ({ opacity: v.get() }));
  return <Animated.View style={[{ width: 9, height: 9, borderRadius: 3, backgroundColor: '#E5484D' }, style]} />;
}

export function RoomScreen({ id }: { id: string }) {
  const { theme } = useTheme();
  const t = useT();
  const { push, pop: popPage } = useNav();
  const goBack = useAnimatedBack() ?? popPage;
  const sheet = useActionSheet();
  const insets = useContentInsets();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const pop = popMode.on;
  const { text, textSecondary } = theme.colors;
  const { room, members, messages, status } = useRoom(id);
  const myId = currentAccount()?.id ?? 'me';
  const isHost = !!room && room.hostId === myId;

  const [popup, setPopup] = useState<null | 'chat' | 'queue' | 'people'>(null);
  const [chatOn, setChatOn] = useState(false); // landscape: the right card shows the chat instead of the lyrics
  const [tileW, setTileW] = useState(0); // portrait: measured width of the now-playing tile (the cover is sized from it)
  const { track: playerTrack, duration: playerDuration, seekTo } = usePlayerPick('track', 'duration', 'seekTo');
  const lyr = useLyrics(playerTrack, landscape, playerDuration);
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const a = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (ev) => setKb(ev.endCoordinates.height));
    const b = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  const chatFade = useSharedValue(0);
  useEffect(() => {
    chatFade.set(withTiming(chatOn ? 1 : 0, { duration: reduced ? 80 : 200 }));
  }, [chatOn, reduced, chatFade]);
  const lyricsLayer = useAnimatedStyle(() => ({ opacity: 1 - chatFade.get() }));
  const chatLayer = useAnimatedStyle(() => ({ opacity: chatFade.get() }));
  const [seen, setSeen] = useState(0); // number of chat messages already read
  const [floats, setFloats] = useState<{ k: number; emoji: string; x: number }[]>([]);
  const floatKey = useRef(0);
  const [now, setNow] = useState(Date.now());

  // leave the room when this page closes
  useEffect(() => () => leaveRoom(id), [id]);

  // progress bar tick
  useEffect(() => {
    const tm = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(tm);
  }, []);

  // emojis from everyone (including me) float up
  useEffect(
    () =>
      onReaction(id, (emoji) => {
        const k = ++floatKey.current;
        setFloats((f) => [...f.slice(-14), { k, emoji, x: 10 + Math.random() * Math.max(60, width - 120) }]);
      }),
    [id, width],
  );

  const textCount = messages.filter((m) => m.kind === 'text').length;
  useEffect(() => {
    if (popup === 'chat' || (landscape && chatOn)) setSeen(textCount);
  }, [popup, chatOn, landscape, textCount]);
  const unread = Math.max(0, textCount - seen);

  const askEnd = useCallback(() => {
    if (!isHost || !room?.live) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    sheet.openActions(
      { title: t('room.endLive'), subtitle: t('room.endLiveSub') },
      [{ label: t('room.endLive'), icon: 'stop-circle', destructive: true, run: () => endLive(id) }],
    );
  }, [isHost, room?.live, sheet, t, id]);

  const control = (a: 'play' | 'pause' | 'next' | 'prev') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    hostControl(id, a);
  };

  const back = (
    <PopButton square height={42} onPress={goBack} accessibilityLabel={t('room.back')} icon={<Ionicons name="chevron-back" size={22} color={text} />} />
  );

  if (!room && status === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={textSecondary} />
      </View>
    );
  }
  if (!room) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
        <Text style={{ color: text, fontSize: 18, fontWeight: '900' }}>{t('room.loadFailed')}</Text>
        <PopButton height={46} label={t('room.back')} onPress={goBack} />
      </View>
    );
  }

  const ended = status === 'ended';
  const np = room.nowPlaying;
  const pos = np ? np.positionMs + (np.paused ? 0 : now - np.at) : 0;
  const dur = np ? np.track.duration * 1000 : 0;
  const frac = dur ? Math.min(1, pos / dur) : 0;
  const shown = members.slice(0, MAX_AVATARS);
  const extra = Math.max(0, members.length - MAX_AVATARS);
  const queue = room.playlists.slice(0, MAX_QUEUE);
  const more = room.playlists.length - queue.length;
  const pText = pop ? '#111111' : text;
  const dark = theme.colors.glassTint === 'dark';

  const liveBtn = (
    <PopButton
      height={34}
      fill={ended ? undefined : '#FFFFFF'}
      disabled={!isHost || ended}
      onPress={askEnd}
      accessibilityLabel={t('room.live')}
      icon={ended ? <Ionicons name="stop-circle" size={16} color={textSecondary} /> : <LiveDot />}
      label={ended ? t('room.ended') : t('room.live')}
    />
  );
  const codeLine = (
    <Text numberOfLines={1} style={{ flex: 1, color: textSecondary, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>
      #{room.code} · {room.privacy === 'public' ? t('room.public') : t('room.private')}
    </Text>
  );
  const progress = (
    <View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: pop ? alpha(popMode.ink, 0.15) : 'rgba(127,127,127,0.25)', overflow: 'hidden', borderWidth: pop ? 1.5 : 0, borderColor: popMode.ink }}>
        <View style={{ width: `${frac * 100}%`, height: '100%', backgroundColor: pop ? POP_ACCENTS.lime : theme.colors.accent }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text style={{ color: textSecondary, fontSize: 11.5, fontWeight: '700' }}>{fmtTime(pos)}</Text>
        <Text style={{ color: textSecondary, fontSize: 11.5, fontWeight: '700' }}>{fmtTime(dur)}</Text>
      </View>
    </View>
  );

  // ROW B: prev / play (double) / next. Listeners only see a note that the host controls the music
  const controls = (h: number) =>
    isHost ? (
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PopButton height={h} style={{ width: '100%' }} disabled={ended} onPress={() => control('prev')} accessibilityLabel="prev" icon={<Ionicons name="play-skip-back" size={22} color={text} />} />
        </View>
        <View style={{ flex: 2, minWidth: 0 }}>
          <PopButton
            height={h}
            style={{ width: '100%' }}
            fill={POP_ACCENTS.lime}
            disabled={ended}
            onPress={() => control(np?.paused ? 'play' : 'pause')}
            accessibilityLabel={np?.paused ? 'play' : 'pause'}
            icon={<Ionicons name={np?.paused ? 'play' : 'pause'} size={28} color={pop ? '#111111' : text} />}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PopButton height={h} style={{ width: '100%' }} disabled={ended} onPress={() => control('next')} accessibilityLabel="next" icon={<Ionicons name="play-skip-forward" size={22} color={text} />} />
        </View>
      </View>
    ) : (
      <PopCard radius={squareRadius(h)} innerStyle={{ minHeight: h, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }}>
        <Text style={{ color: textSecondary, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{t('room.hostOnly')}</Text>
      </PopCard>
    );

  // people tile: stacked avatars + listener count, opens the People popup
  const peopleBtn = (h: number) => (
    <PopButton height={h} style={{ width: '100%', justifyContent: 'flex-start', paddingHorizontal: 10 }} onPress={() => setPopup('people')} accessibilityLabel={t('room.listening')}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {shown.map((m, i) => (
          <Avatar key={m.userId} name={m.name} uri={m.avatar} size={28} host={m.isHost} style={{ marginLeft: i ? -8 : 0 }} />
        ))}
        {extra > 0 && (
          <View style={{ marginLeft: -8, height: 28, minWidth: 28, paddingHorizontal: 4, borderRadius: squareRadius(28), alignItems: 'center', justifyContent: 'center', backgroundColor: POP_ACCENTS.yellow, borderWidth: pop ? 2 : 0, borderColor: popMode.ink }}>
            <Text style={{ fontSize: 10.5, fontWeight: '900', color: '#111111' }}>+{extra}</Text>
          </View>
        )}
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 }}>
        <Ionicons name="headset" size={16} color={pop ? '#111111' : textSecondary} />
        <RollingNumber value={room.listenerCount} size={18} color={text} />
      </View>
    </PopButton>
  );

  // TILE E: the host's queue (max 4 rows)
  const queueTile = (
    <PopCard radius={22} solid={0.55} innerStyle={{ padding: 12, gap: 9 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: text, fontSize: 15, fontWeight: '900' }}>{t('room.queue')}</Text>
        <Text style={{ color: textSecondary, fontSize: 12.5, fontWeight: '800' }}>{t(room.playlists.length === 1 ? 'room.nPlaylists.one' : 'room.nPlaylists', { n: room.playlists.length })}</Text>
      </View>
      {queue.map((p) => (
        <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <CoverBox uri={p.thumb} size={38} icon={p.id === 'liked' ? 'heart' : 'musical-notes'} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: text, fontSize: 14, fontWeight: '800' }}>
              {p.title}
            </Text>
            <Text style={{ color: textSecondary, fontSize: 12, fontWeight: '600' }}>{t('room.songs', { n: p.count })}</Text>
          </View>
          {np?.playlistId === p.id && <Ionicons name="volume-high" size={16} color={textSecondary} />}
        </View>
      ))}
      {more > 0 && <PopButton height={38} label={t('room.more', { n: more })} onPress={() => setPopup('queue')} style={{ width: '100%' }} />}
      {more <= 0 && room.playlists.length > 0 && <PopButton height={38} label={t('room.openQueue')} onPress={() => setPopup('queue')} style={{ width: '100%' }} />}
    </PopCard>
  );

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {back}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: text, fontSize: 22, fontWeight: '900' }}>
          {room.name}
        </Text>
        <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12.5, fontWeight: '700' }}>
          {room.hostName}
        </Text>
      </View>
    </View>
  );
  const endedCard = ended && (
    <Animated.View entering={FadeIn.duration(reduced ? 80 : 200)}>
      <PopCard radius={18} fill={POP_ACCENTS.yellow} innerStyle={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons name="stop-circle" size={22} color={pop ? '#111111' : text} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: pop ? '#111111' : text, fontSize: 15, fontWeight: '900' }}>{t('room.ended')}</Text>
          <Text style={{ color: pop ? '#333333' : textSecondary, fontSize: 12.5, fontWeight: '600' }}>{t('room.endedHint')}</Text>
        </View>
      </PopCard>
    </Animated.View>
  );

  const enter = (i: number) => (reduced ? FadeIn.duration(120) : FadeInDown.delay(i * 50).duration(260));
  const padH = { paddingLeft: 16 + (insets.left ?? 0), paddingRight: 16 + (insets.right ?? 0) };

  // ---------------------------------------------------------------- PORTRAIT: bento tiles A..E
  const portrait = (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + insets.endPadding, gap: 12 }, padH]}>
      {header}
      {endedCard}
      {/* TILE A: LIVE + code, cover, title, progress. The cover is sized from the measured tile, never from the window */}
      <Animated.View entering={enter(0)} onLayout={(e) => setTileW(e.nativeEvent.layout.width)}>
        <PopCard radius={26} solid={0.6} innerStyle={{ padding: 14, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {liveBtn}
            {codeLine}
          </View>
          <View style={{ alignItems: 'center' }}>
            <CoverBox uri={np?.track.thumb} size={Math.min(240, Math.round(((tileW || width - 32) - 28) * 0.62))} color={np?.track.color} icon="musical-notes" />
          </View>
          <View style={{ gap: 3 }}>
            <Text numberOfLines={1} style={{ color: text, fontSize: 20, fontWeight: '900', textAlign: 'center' }}>
              {np?.track.title ?? room.name}
            </Text>
            <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center' }}>
              {np?.track.artist ?? room.hostName}
            </Text>
          </View>
          {progress}
        </PopCard>
      </Animated.View>
      {/* ROW B */}
      <Animated.View entering={enter(1)}>{controls(64)}</Animated.View>
      {/* ROW C: people + chat */}
      <Animated.View entering={enter(2)} style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>{peopleBtn(56)}</View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PopButton
            height={56}
            style={{ width: '100%' }}
            fill={POP_ACCENTS.sky}
            icon={<Ionicons name="chatbubble-ellipses" size={20} color={pop ? '#111111' : text} />}
            label={t('room.chat')}
            badge={unread}
            onPress={() => setPopup('chat')}
          />
        </View>
      </Animated.View>
      {/* ROW D: 4 recent reactions + "+" */}
      <Animated.View entering={enter(3)}>
        <ReactButton roomId={id} size={56} disabled={ended} />
      </Animated.View>
      {/* TILE E */}
      <Animated.View entering={enter(4)}>{queueTile}</Animated.View>
    </ScrollView>
  );

  // ---------------------------------------------------------------- LANDSCAPE: player left, lyrics / chat card right
  // Everything stays above the mini player (endPadding) and, while typing, above the keyboard. The left column is
  // sized to fit a phone in landscape (~300 pt tall) without scrolling: header 42, card 108, controls 48, people 48, reactions 44.
  const bottomGap = Math.max(insets.endPadding, kb ? kb + 8 : 0);
  const landscapeView = (
    <View style={[{ flex: 1, flexDirection: 'row', gap: 12, paddingTop: insets.top + 8 }, padH]}>
      <ScrollView style={{ flex: 0.46 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: insets.endPadding }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>{header}</View>
          {liveBtn}
        </View>
        {endedCard}
        <PopCard radius={20} solid={0.6} innerStyle={{ padding: 10, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <CoverBox uri={np?.track.thumb} size={86} color={np?.track.color} icon="musical-notes" />
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <View>
              <Text numberOfLines={1} style={{ color: text, fontSize: 16, fontWeight: '900' }}>
                {np?.track.title ?? room.name}
              </Text>
              <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12.5, fontWeight: '700', marginTop: 1 }}>
                {np?.track.artist ?? room.hostName} · #{room.code}
              </Text>
            </View>
            {progress}
          </View>
        </PopCard>
        {controls(48)}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 2, minWidth: 0 }}>{peopleBtn(48)}</View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <PopButton height={48} style={{ width: '100%' }} onPress={() => setPopup('queue')} accessibilityLabel={t('room.queue')} icon={<Ionicons name="list" size={22} color={text} />} />
          </View>
        </View>
        <ReactButton roomId={id} size={44} disabled={ended} />
      </ScrollView>

      <PopCard radius={24} solid={0.6} style={{ flex: 0.54, minWidth: 0, marginBottom: bottomGap }} innerStyle={{ flex: 1, overflow: 'hidden', borderRadius: 24 }}>
        {/* lyrics, smaller than the full player so a line fits the card; the chat button sits bottom-right */}
        <Animated.View pointerEvents={chatOn ? 'none' : 'box-none'} style={[StyleSheet.absoluteFill, lyricsLayer]}>
          <View style={{ flex: 1, paddingHorizontal: 10 }}>
            <LyricsView scale={0.6} status={lyr.status} lyrics={lyr.lyrics} onSeek={isHost ? seekTo : () => {}} ink={pop && !dark ? '#111111' : undefined} mark={pop && !dark ? '#D4F25A' : undefined} />
          </View>
          <View style={{ position: 'absolute', right: 12, bottom: 12 }}>
            <PopButton square height={44} fill={POP_ACCENTS.sky} badge={unread} accessibilityLabel={t('room.chat')} onPress={() => setChatOn(true)} icon={<Ionicons name="chatbubble-ellipses" size={20} color={pText} />} />
          </View>
        </Animated.View>
        {/* chat: a small header with the way back to the lyrics (top-right, so it never covers the input) */}
        <Animated.View pointerEvents={chatOn ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, chatLayer]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 10, paddingTop: 10 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: text, fontSize: 16, fontWeight: '900' }}>
              {t('room.chatTitle', { n: members.length })}
            </Text>
            <PopButton square height={40} fill={POP_ACCENTS.yellow} accessibilityLabel={t('room.showLyrics')} onPress={() => { Keyboard.dismiss(); setChatOn(false); }} icon={<Ionicons name="musical-notes" size={19} color={pText} />} />
          </View>
          <ChatPanel roomId={id} members={members} messages={messages} />
        </Animated.View>
      </PopCard>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      {landscape ? landscapeView : portrait}

      {/* reactions float over everything */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 90, height: 240 }}>
        {floats.map((f) => (
          <FloatingEmoji key={f.k} emoji={f.emoji} x={f.x} onDone={() => setFloats((l) => l.filter((x) => x.k !== f.k))} />
        ))}
      </View>

      {popup === 'chat' && <ChatPopup roomId={id} members={members} messages={messages} onClose={() => setPopup(null)} />}
      {popup === 'queue' && <QueuePopup room={room} onClose={() => setPopup(null)} />}
      {popup === 'people' && <PeoplePopup members={members} myId={myId} onOpenUser={(uid) => push({ type: 'user', id: uid })} onClose={() => setPopup(null)} />}
    </View>
  );
}

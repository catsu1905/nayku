// Music room page (04/12): the player is a concert ticket (RoomTicket), then the host's controls and one social bar
// (host avatar, listeners, react, chat). Host only controls the music. Chat / Queue / People are floating popups (RoomPopups).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { cancelAnimation, Easing, FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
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
import { ChatsIcon, ReactionGlyph } from '../components/ReactIcons';
import { RoomTicket } from '../components/RoomTicket';
import { Avatar, CoverBox, EASE, PopButton, PopCard, RollingNumber, alpha, canCopy, copyText } from '../components/PopKit';
import { ChatPopup, PeoplePopup, QueuePopup } from '../components/RoomPopups';
import { squareRadius } from '../components/Glass';
import { Tap } from '../components/Tap';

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
  const [tileW, setTileW] = useState(0); // portrait: measured width of the ticket (the cover is sized from it)
  const { track: playerTrack, duration: playerDuration, seekTo } = usePlayerPick('track', 'duration', 'seekTo');
  const lyr = useLyrics(playerTrack, landscape, playerDuration);

  // the listener button bounces a little each time the count goes up (nothing when it goes down)
  const bump = useSharedValue(0);
  const lastCount = useRef<number | null>(null);
  const listenerCount = room?.listenerCount ?? 0;
  useEffect(() => {
    const prev = lastCount.current;
    lastCount.current = listenerCount;
    if (prev === null || listenerCount <= prev || reduced) return;
    bump.set(withSequence(withTiming(1, { duration: 120, easing: EASE }), withSpring(0, { duration: 300, dampingRatio: 0.6 })));
  }, [listenerCount, reduced, bump]);
  const bumpStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -3 * bump.get() }, { scale: 1 + 0.08 * bump.get() }] }));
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
    if (popup === 'chat') setSeen(textCount);
  }, [popup, textCount]);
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
  const privacyLabel = (
    <Text numberOfLines={1} style={{ flex: 1, color: textSecondary, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>
      {room.privacy === 'public' ? t('room.public') : t('room.private')}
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

  // ticket stub: the room code (tap copies it where the clipboard exists) and the queue button
  const copyCode = async () => {
    if (await copyText(room.code)) sheet.toast(t('room.copied'));
  };
  const stub = (h: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 16 }}>
      <Tap kind="button" radius={10} disabled={!canCopy()} onPress={copyCode} hitSlop={8} accessibilityLabel={t('room.copy')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ color: text, fontSize: h >= 56 ? 18 : 16, fontWeight: '900' }}>
          #{room.code}
        </Text>
        {canCopy() && <Ionicons name="copy-outline" size={16} color={textSecondary} />}
      </Tap>
      <PopButton height={h >= 56 ? 40 : 34} onPress={() => setPopup('queue')} accessibilityLabel={t('room.queueShort')} icon={<Ionicons name="list" size={18} color={text} />} label={`${t('room.queueShort')} · ${room.playlists.length}`} />
    </View>
  );

  // SOCIAL BAR: host avatar (left) · listeners (bounces when someone joins) · react · chat
  const hostMember = members.find((m) => m.isHost);
  const social = (h: number, av: number, gap: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap }}>
      <Tap kind="button" radius={Math.round(av * 0.3)} onPress={() => push({ type: 'user', id: room.hostId })} hitSlop={6} accessibilityLabel={room.hostName}>
        <Avatar name={room.hostName} uri={hostMember?.avatar} size={av} host />
      </Tap>
      <View style={{ flex: 1 }} />
      <Animated.View style={bumpStyle}>
        <PopButton height={h} style={{ paddingHorizontal: 14 }} onPress={() => setPopup('people')} accessibilityLabel={t('room.listening')}>
          <Ionicons name="headset" size={18} color={pop ? '#111111' : textSecondary} />
          <RollingNumber value={room.listenerCount} size={18} color={text} />
        </PopButton>
      </Animated.View>
      <ReactButton roomId={id} size={h} disabled={ended} />
      <PopButton square height={h} fill={POP_ACCENTS.sky} badge={unread} accessibilityLabel={t('room.chat')} onPress={() => setPopup('chat')} icon={<ChatsIcon size={Math.round(h * 0.46)} color={pText} />} />
    </View>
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

  // ---------------------------------------------------------------- PORTRAIT: ticket, controls, social bar
  const coverSize = Math.min(260, Math.round(((tileW || width - 32) - 28) * 0.7));
  const portrait = (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + insets.endPadding, gap: 12 }, padH]}>
      {header}
      {endedCard}
      {/* the cover is sized from the measured ticket, never from the window */}
      <Animated.View entering={enter(0)} onLayout={(e) => setTileW(e.nativeEvent.layout.width)}>
        <RoomTicket stubHeight={56} stub={stub(56)}>
          <View style={{ padding: 14, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {liveBtn}
              {privacyLabel}
            </View>
            <View style={{ alignItems: 'center' }}>
              <CoverBox uri={np?.track.thumb} size={coverSize} color={np?.track.color} icon="musical-notes" />
            </View>
            <View style={{ gap: 3 }}>
              <Text numberOfLines={1} style={{ color: text, fontSize: 22, fontWeight: '900', textAlign: 'center' }}>
                {np?.track.title ?? room.name}
              </Text>
              <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center' }}>
                {np?.track.artist ?? room.hostName}
              </Text>
            </View>
            {progress}
          </View>
        </RoomTicket>
      </Animated.View>
      <Animated.View entering={enter(1)}>{controls(64)}</Animated.View>
      <Animated.View entering={enter(2)}>{social(56, 48, 10)}</Animated.View>
    </ScrollView>
  );

  // ---------------------------------------------------------------- LANDSCAPE: ticket + controls + social bar left, lyrics right
  // The left column scrolls; everything stays above the mini player (endPadding).
  const landscapeView = (
    <View style={[{ flex: 1, flexDirection: 'row', gap: 12, paddingTop: insets.top + 8 }, padH]}>
      <ScrollView style={{ flex: 0.46 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: insets.endPadding }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>{header}</View>
          {liveBtn}
        </View>
        {endedCard}
        <RoomTicket stubHeight={44} stub={stub(44)}>
          <View style={{ padding: 10, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <CoverBox uri={np?.track.thumb} size={86} color={np?.track.color} icon="musical-notes" />
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <View>
                <Text numberOfLines={1} style={{ color: text, fontSize: 16, fontWeight: '900' }}>
                  {np?.track.title ?? room.name}
                </Text>
                <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12.5, fontWeight: '700', marginTop: 1 }}>
                  {np?.track.artist ?? room.hostName}
                </Text>
              </View>
              {progress}
            </View>
          </View>
        </RoomTicket>
        {controls(48)}
        {social(48, 40, 8)}
      </ScrollView>

      <PopCard radius={24} solid={0.6} style={{ flex: 0.54, minWidth: 0, marginBottom: insets.endPadding }} innerStyle={{ flex: 1, overflow: 'hidden', borderRadius: 24 }}>
        <View style={{ flex: 1, paddingHorizontal: 10 }}>
          <LyricsView scale={0.6} status={lyr.status} lyrics={lyr.lyrics} onSeek={isHost ? seekTo : () => {}} ink={pop && !dark ? '#111111' : undefined} mark={pop && !dark ? '#D4F25A' : undefined} />
        </View>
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

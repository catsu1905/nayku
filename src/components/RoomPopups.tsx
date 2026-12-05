// Music room popups (04/12): Chat, Host queue, People. All three float over the room and close on a tap outside.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeInDown, FadeInLeft, FadeInRight, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { useT } from '../i18n';
import { popMode, POP_ACCENTS } from '../theme/pop';
import type { Track } from '../data/mock';
import { roomPlaylistTracks, sendMessage, type Room, type RoomMember, type RoomMessage, type RoomPlaylist } from '../data/rooms';
import { getProfileCard, setFollow } from '../data/community';
import { currentAccount } from '../data/auth';
import { GlassFill } from './Glass';
import { useActionSheet } from './ActionSheet';
import { Avatar, CoverBox, FloatPopup, PopButton, PopCard, PopInput, PopupHeader, alpha } from './PopKit';

const fmtDur = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------------------------------------------------------
// Chat, Telegram style (04/12). Mine: right, theme accent colour. Others: left, white (glass: a glass bubble), name above the
// first bubble of a group and the avatar beside the last one. A group = consecutive texts of one user within 3 minutes.
// ChatPanel is the list + input without a shell: the popup (portrait) and the right card of the landscape room page use it.
const GROUP_MS = 3 * 60 * 1000;
const hhmm = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function ChatPanel({ roomId, members, messages }: { roomId: string; members: RoomMember[]; messages: RoomMessage[] }) {
  const { theme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const { text, textSecondary, accent, onAccent } = theme.colors;
  const [draft, setDraft] = useState('');
  const sheet = useActionSheet();
  const list = useRef<FlatList<RoomMessage>>(null);
  const myId = currentAccount()?.id;
  // Only bubbles that arrive while the panel is open animate; the ones already there (or scrolled back into view) do not
  // (my message is shown first with a temporary id and then swapped for the saved one: the swap must not animate again)
  const known = useRef<Set<string> | null>(null);
  const sig = (m: RoomMessage) => `${m.userId}|${m.text}`;
  if (known.current === null) known.current = new Set(messages.flatMap((m) => [m.id, sig(m)]));
  useEffect(() => {
    messages.forEach((m) => {
      known.current!.add(m.id);
      if (m.id.startsWith('tmp:')) known.current!.add(sig(m));
    });
  });

  useEffect(() => {
    const id = setTimeout(() => list.current?.scrollToEnd({ animated: !reduced }), 60);
    return () => clearTimeout(id);
  }, [messages.length, reduced]);

  const send = () => {
    const body = draft.trim();
    if (!body) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setDraft('');
    sendMessage(roomId, body).catch((e) => {
      setDraft(body);
      sheet.toast(t(e?.message === 'slow_down' ? 'room.slowDown' : 'room.err.generic'));
    });
  };

  const sameGroup = (a?: RoomMessage, b?: RoomMessage) => !!a && !!b && a.kind === 'text' && b.kind === 'text' && a.userId === b.userId && Math.abs(b.at - a.at) <= GROUP_MS;

  const row = ({ item, index }: { item: RoomMessage; index: number }) => {
    const fresh = !known.current!.has(item.id) && !(item.kind === 'text' && !item.id.startsWith('tmp:') && known.current!.has(sig(item)));
    if (item.kind !== 'text') {
      const line =
        item.kind === 'join'
          ? t('room.joined', { name: item.name })
          : item.kind === 'leave'
          ? t('room.left', { name: item.name })
          : t('room.playingNow', { title: item.text });
      return (
        <Animated.View entering={fresh ? FadeIn.duration(reduced ? 80 : 180) : undefined} style={{ alignItems: 'center', marginVertical: 6 }}>
          <View style={{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, backgroundColor: alpha(pop ? popMode.ink : text, 0.08), maxWidth: '90%' }}>
            <Text numberOfLines={2} style={{ color: textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
              {line}
            </Text>
          </View>
        </Animated.View>
      );
    }
    const mine = !!myId && item.userId === myId;
    const first = !sameGroup(messages[index - 1], item);
    const last = !sameGroup(item, messages[index + 1]);
    const host = members.find((m) => m.userId === item.userId)?.isHost;
    const enter = !fresh ? undefined : reduced ? FadeIn.duration(80) : mine ? FadeInRight.duration(180) : FadeInLeft.duration(180);
    // the corner next to the sender's side is tight on the last bubble of a group (the "tail")
    const R = 18;
    const corners = mine ? { borderBottomRightRadius: last ? 6 : R } : { borderBottomLeftRadius: last ? 6 : R };
    const fill = mine ? accent : pop ? '#FFFFFF' : undefined;
    const ink = mine ? onAccent : pop ? '#111111' : text;
    return (
      <Animated.View entering={enter} style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: 6, marginTop: first ? 8 : 2 }}>
        {!mine && (
          <View style={{ width: 28 }}>
            {last && <Avatar name={item.name} uri={item.avatar} size={28} host={host} />}
          </View>
        )}
        <View style={{ maxWidth: '78%', alignItems: mine ? 'flex-end' : 'flex-start' }}>
          {!mine && first && (
            <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12, fontWeight: '800', marginBottom: 2, marginLeft: 4 }}>
              {item.name}
            </Text>
          )}
          <View
            style={[
              { paddingHorizontal: 12, paddingVertical: 8, borderRadius: R, borderCurve: 'continuous' },
              corners,
              fill ? { backgroundColor: fill } : null,
              pop ? { borderWidth: 2, borderColor: popMode.ink } : null,
              item.id.startsWith('tmp:') ? { opacity: 0.65 } : null, // still on its way to the server
            ]}
          >
            {!mine && !pop && <GlassFill radius={R} solid={0.5} slab lens={false} />}
            <Text style={{ color: ink, fontSize: 15, lineHeight: 20 }}>{item.text}</Text>
            <Text style={{ color: ink, opacity: 0.6, fontSize: 11, fontWeight: '700', alignSelf: 'flex-end', marginTop: 2 }}>{hhmm(item.at)}</Text>
          </View>
        </View>
      </Animated.View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => m.id}
        renderItem={row}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 14, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: textSecondary, fontSize: 13.5 }}>{t('room.noMessages')}</Text>
          </View>
        }
      />
      <View style={{ flexDirection: 'row', gap: 10, padding: 12, alignItems: 'center', borderTopWidth: 1.5, borderStyle: 'dashed', borderTopColor: pop ? alpha(popMode.ink, 0.35) : theme.colors.border }}>
        <PopInput
          value={draft}
          onChangeText={setDraft}
          maxLength={300}
          height={44}
          placeholder={t('room.chatPlaceholder')}
          placeholderTextColor={textSecondary}
          returnKeyType="send"
          onSubmitEditing={send}
          blurOnSubmit={false}
          boxStyle={{ flex: 1 }}
        />
        <PopButton square height={44} fill={POP_ACCENTS.lime} disabled={!draft.trim()} accessibilityLabel={t('room.send')} icon={<Ionicons name="send" size={19} color={pop ? '#111111' : text} />} onPress={send} />
      </View>
    </View>
  );
}

export function ChatPopup({ roomId, members, messages, onClose }: { roomId: string; members: RoomMember[]; messages: RoomMessage[]; onClose: () => void }) {
  const t = useT();
  const { height: winH } = useWindowDimensions();
  return (
    <FloatPopup onClose={onClose} align="center" keyboard maxWidth={560}>
      {(close) => (
        <PopCard radius={26} solid={0.6} style={{ height: Math.min(520, winH * 0.72), maxHeight: '100%' }} innerStyle={{ flex: 1 }}>
          <PopupHeader title={t('room.chatTitle', { n: members.length })} onClose={close} />
          <ChatPanel roomId={roomId} members={members} messages={messages} />
        </PopCard>
      )}
    </FloatPopup>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Host queue: every playlist of the room. Tap a playlist → its songs open below it in their own scroll box; the
// playlist row stays put, so tapping it again closes the songs. The popup itself does not scroll while you scroll them.
function PlaylistRow({ roomId, p, open, onToggle, index }: { roomId: string; p: RoomPlaylist; open: boolean; onToggle: () => void; index: number }) {
  const { theme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const { text, textSecondary } = theme.colors;
  const [tracks, setTracks] = useState<Track[] | null>(null);

  useEffect(() => {
    if (!open || tracks) return;
    let alive = true;
    roomPlaylistTracks(roomId, p.id).then((r) => alive && setTracks(r));
    return () => {
      alive = false;
    };
  }, [open, tracks, roomId, p.id]);

  return (
    <Animated.View entering={index < 12 ? FadeInDown.delay(reduced ? 0 : index * 30).duration(reduced ? 80 : 220) : undefined} layout={reduced ? undefined : LinearTransition.duration(200)} style={{ marginBottom: 9 }}>
      <PopCard radius={16} onPress={onToggle} fill={open ? POP_ACCENTS.yellow : undefined} innerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 }}>
        <CoverBox uri={p.thumb} size={42} icon={p.id === 'liked' ? 'heart' : 'musical-notes'} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: open && pop ? '#111111' : text, fontSize: 14.5, fontWeight: '800' }}>
            {p.title}
          </Text>
          <Text style={{ color: open && pop ? '#333333AA' : textSecondary, fontSize: 12, fontWeight: '600', marginTop: 1 }}>{t('room.songs', { n: p.count })}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={open && pop ? '#111111' : textSecondary} />
      </PopCard>
      {open && (
        <Animated.View entering={FadeIn.duration(reduced ? 80 : 180)} style={{ marginTop: 6, marginHorizontal: 4, maxHeight: 230 }}>
          {!tracks ? (
            <ActivityIndicator color={textSecondary} style={{ padding: 16 }} />
          ) : (
            <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false}>
              {tracks.map((tr, i) => (
                <View key={tr.id + i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
                  <CoverBox uri={tr.thumb} size={34} color={tr.color} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: text, fontSize: 13.5, fontWeight: '700' }}>
                      {tr.title}
                    </Text>
                    <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12, marginTop: 1 }}>
                      {tr.artist}
                    </Text>
                  </View>
                  <Text style={{ color: textSecondary, fontSize: 12, fontWeight: '700' }}>{fmtDur(tr.duration)}</Text>
                </View>
              ))}
            </ScrollView>
          )}
        </Animated.View>
      )}
    </Animated.View>
  );
}

export function QueuePopup({ room, onClose }: { room: Room; onClose: () => void }) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <FloatPopup onClose={onClose} align="bottom" maxWidth={560}>
      {(close) => (
        <PopCard radius={26} solid={0.6} style={{ maxHeight: '100%' }} innerStyle={{ maxHeight: '100%' }}>
          <PopupHeader title={t('room.queueTitle', { n: room.playlists.length })} onClose={close} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14 }}>
            {room.playlists.map((p, i) => (
              <PlaylistRow
                key={p.id}
                roomId={room.id}
                p={p}
                index={i}
                open={openId === p.id}
                onToggle={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setOpenId((cur) => (cur === p.id ? null : p.id));
                }}
              />
            ))}
          </ScrollView>
        </PopCard>
      )}
    </FloatPopup>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// People: who is listening. Tap a person → their library; the Follow button toggles right on the row.
export function PeoplePopup({ members, myId, onOpenUser, onClose }: { members: RoomMember[]; myId: string; onOpenUser: (userId: string) => void; onClose: () => void }) {
  const { theme } = useTheme();
  const t = useT();
  const sheet = useActionSheet();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const { text, textSecondary } = theme.colors;
  const [following, setFollowing] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const real = (m: RoomMember) => m.userId !== myId;

  useEffect(() => {
    let alive = true;
    members.filter(real).forEach((m) => {
      getProfileCard(m.userId)
        .then((c) => c && alive && setFollowing((f) => ({ ...f, [m.userId]: c.isFollowing })))
        .catch(() => {});
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members.length]);

  const toggle = async (m: RoomMember) => {
    if (busy) return;
    const next = !following[m.userId];
    setBusy(m.userId);
    setFollowing((f) => ({ ...f, [m.userId]: next }));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      await setFollow(m.userId, next);
    } catch {
      setFollowing((f) => ({ ...f, [m.userId]: !next }));
      sheet.toast(t('room.loadFailed'));
    }
    setBusy(null);
  };

  return (
    <FloatPopup onClose={onClose} align="center" maxWidth={460}>
      {(close) => (
        <PopCard radius={26} solid={0.6} style={{ maxHeight: '100%' }} innerStyle={{ maxHeight: '100%' }}>
          <PopupHeader title={t('room.peopleTitle', { n: members.length })} onClose={close} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 14 }}>
            {members.map((m, i) => (
              <Animated.View key={m.userId} entering={i < 12 ? FadeInDown.delay(reduced ? 0 : i * 30).duration(reduced ? 80 : 220) : undefined} style={{ marginBottom: 9 }}>
                <PopCard
                  radius={16}
                  onPress={() => {
                    close();
                    setTimeout(() => onOpenUser(m.userId), 170);
                  }}
                  innerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 }}
                >
                  <Avatar name={m.name} uri={m.avatar} size={40} host={m.isHost} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: text, fontSize: 14.5, fontWeight: '800' }}>
                      {m.name}
                    </Text>
                    <Text style={{ color: textSecondary, fontSize: 12, fontWeight: '600', marginTop: 1 }}>{m.isHost ? t('room.host') : t('room.listener')}</Text>
                  </View>
                  {real(m) && (
                    <PopButton
                      height={34}
                      fill={following[m.userId] ? undefined : POP_ACCENTS.lime}
                      label={following[m.userId] ? t('room.following') : t('room.follow')}
                      disabled={busy === m.userId}
                      onPress={() => toggle(m)}
                    />
                  )}
                </PopCard>
              </Animated.View>
            ))}
          </ScrollView>
        </PopCard>
      )}
    </FloatPopup>
  );
}

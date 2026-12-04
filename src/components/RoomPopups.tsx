// Music room popups (04/12): Chat, Host queue, People. All three float over the room and close on a tap outside.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeInDown, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { useT } from '../i18n';
import { popMode, POP_ACCENTS } from '../theme/pop';
import type { Track } from '../data/mock';
import { roomPlaylistTracks, sendMessage, type Room, type RoomMember, type RoomMessage, type RoomPlaylist } from '../data/rooms';
import { getProfileCard, setFollow } from '../data/community';
import { useActionSheet } from './ActionSheet';
import { Avatar, CoverBox, FloatPopup, PopButton, PopCard, PopInput, PopupHeader, alpha } from './PopKit';

const fmtDur = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------------------------------------------------------
// Chat. Newest message at the bottom, input pinned under the list.
export function ChatPopup({ roomId, members, messages, onClose }: { roomId: string; members: RoomMember[]; messages: RoomMessage[]; onClose: () => void }) {
  const { theme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const { text, textSecondary } = theme.colors;
  const [draft, setDraft] = useState('');
  const sheet = useActionSheet();
  const list = useRef<FlatList<RoomMessage>>(null);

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

  const row = ({ item }: { item: RoomMessage }) => {
    if (item.kind !== 'text') {
      const line =
        item.kind === 'join'
          ? t('room.joined', { name: item.name })
          : item.kind === 'leave'
          ? t('room.left', { name: item.name })
          : t('room.playingNow', { title: item.text });
      return (
        <Animated.View entering={FadeIn.duration(reduced ? 80 : 180)} style={{ alignItems: 'center', marginVertical: 5 }}>
          <Text numberOfLines={2} style={{ color: textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
            {line}
          </Text>
        </Animated.View>
      );
    }
    const host = members.find((m) => m.userId === item.userId)?.isHost;
    return (
      <Animated.View entering={reduced ? FadeIn.duration(80) : FadeInDown.duration(200)} style={{ flexDirection: 'row', gap: 9, marginVertical: 5, alignItems: 'flex-start' }}>
        <Avatar name={item.name} uri={item.avatar} size={30} host={host} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12, fontWeight: '800' }}>
            {item.name}
          </Text>
          <Text style={{ color: text, fontSize: 14.5, lineHeight: 19, marginTop: 1 }}>{item.text}</Text>
        </View>
      </Animated.View>
    );
  };

  return (
    <FloatPopup onClose={onClose} align="bottom" keyboard maxWidth={560}>
      {(close) => (
        <PopCard radius={26} solid={0.6} style={{ height: 460, maxHeight: '100%' }} innerStyle={{ flex: 1 }}>
          <PopupHeader title={t('room.chatTitle', { n: members.length })} onClose={close} />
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

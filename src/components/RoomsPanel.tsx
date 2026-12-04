// Home › Music rooms (04/12): join by a 4-digit code, or pick one of the public rooms that are live now.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { useT, type StringKey } from '../i18n';
import { useNav } from '../nav/Nav';
import { popMode, POP_ACCENTS } from '../theme/pop';
import { joinRoomByCode, listPublicRooms, type Room } from '../data/rooms';
import { Avatar, CoverBox, PopButton, PopCard, PopInput, RollingNumber } from './PopKit';

// up to 4 covers of the room's playlists, side by side, so every room looks different
function Collage({ room }: { room: Room }) {
  const thumbs = room.playlists.slice(0, 4);
  return (
    <View style={{ flexDirection: 'row' }}>
      {thumbs.map((p, i) => (
        <View key={p.id} style={{ marginLeft: i ? -14 : 0, zIndex: 10 - i }}>
          <CoverBox uri={p.thumb} size={46} icon={p.id === 'liked' ? 'heart' : 'musical-notes'} />
        </View>
      ))}
    </View>
  );
}

export function RoomsPanel() {
  const { theme } = useTheme();
  const t = useT();
  const { push } = useNav();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const { text, textSecondary } = theme.colors;
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRooms(await listPublicRooms());
    } catch {
      setRooms((r) => r ?? []);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const open = async (c: string, fromList?: boolean) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const room = await joinRoomByCode(c);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      push({ type: 'room', id: room.id });
      if (!fromList) setCode('');
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      const key = `room.err.${e?.message}` as StringKey;
      const known = ['not_found', 'too_many_attempts', 'ended', 'full'].includes(e?.message);
      setErr(t(known ? key : 'room.err.generic'));
      if (fromList) load(); // the list was out of date
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: 14 }}>
      <PopCard radius={22} solid={0.55} innerStyle={{ padding: 12, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <PopInput
            value={code}
            onChangeText={(v) => {
              setCode(v.replace(/\D/g, '').slice(0, 4));
              if (err) setErr(null);
            }}
            keyboardType="number-pad"
            maxLength={4}
            height={50}
            placeholder={t('room.joinPlaceholder')}
            placeholderTextColor={textSecondary}
            returnKeyType="go"
            onSubmitEditing={() => code.length === 4 && open(code)}
            boxStyle={{ flex: 1 }}
          />
          <PopButton height={50} fill={POP_ACCENTS.lime} label={t('room.join')} disabled={code.length !== 4 || busy} onPress={() => open(code)} icon={busy ? <ActivityIndicator color={pop ? '#111111' : text} /> : undefined} />
        </View>
        {!!err && (
          <Animated.View entering={FadeIn.duration(reduced ? 80 : 160)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="alert-circle" size={16} color="#E5484D" />
            <Text style={{ flex: 1, color: '#E5484D', fontSize: 13, fontWeight: '700' }}>{err}</Text>
          </Animated.View>
        )}
      </PopCard>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: text, fontSize: 18, fontWeight: '900' }}>{t('room.publicRooms')}</Text>
        <PopButton square height={38} disabled={loading} accessibilityLabel={t('room.refresh')} onPress={load} icon={loading ? <ActivityIndicator color={text} /> : <Ionicons name="refresh" size={19} color={text} />} />
      </View>

      {rooms === null ? (
        <ActivityIndicator color={textSecondary} style={{ marginTop: 20 }} />
      ) : rooms.length === 0 ? (
        <Animated.View entering={FadeIn.duration(reduced ? 80 : 200)}>
          <PopCard radius={22} solid={0.45} innerStyle={{ padding: 18, gap: 6, alignItems: 'center' }}>
            <Ionicons name="radio-outline" size={30} color={textSecondary} />
            <Text style={{ color: text, fontSize: 15, fontWeight: '800', textAlign: 'center' }}>{t('room.noPublic')}</Text>
            <Text style={{ color: textSecondary, fontSize: 13, textAlign: 'center' }}>{t('room.noPublicHint')}</Text>
          </PopCard>
        </Animated.View>
      ) : (
        rooms.map((r, i) => (
          <Animated.View key={r.id} entering={i < 10 ? FadeInDown.delay(reduced ? 0 : i * 40).duration(reduced ? 80 : 240) : undefined}>
            <PopCard radius={22} solid={0.55} onPress={() => open(r.code, true)} innerStyle={{ padding: 12, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Collage room={r} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: text, fontSize: 16, fontWeight: '900' }}>
                    {r.name}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                    <Avatar name={r.hostName} uri={r.hostAvatar} size={18} />
                    <Text numberOfLines={1} style={{ flex: 1, color: textSecondary, fontSize: 12.5, fontWeight: '700' }}>
                      {t('room.by', { name: r.hostName })}
                    </Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 3, backgroundColor: '#E5484D' }} />
                    <Text style={{ color: text, fontSize: 11.5, fontWeight: '900' }}>{t('room.live')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons name="headset" size={14} color={textSecondary} />
                    <RollingNumber value={r.listenerCount} size={15} color={text} />
                  </View>
                </View>
              </View>
              {!!r.nowPlaying && (
                <Text numberOfLines={1} style={{ color: textSecondary, fontSize: 12.5, fontWeight: '700' }}>
                  ♪ {r.nowPlaying.track.title} · {r.nowPlaying.track.artist}
                </Text>
              )}
            </PopCard>
          </Animated.View>
        ))
      )}
    </View>
  );
}

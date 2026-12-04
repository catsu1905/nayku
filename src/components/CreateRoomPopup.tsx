// Create a music room (04/12): bottom sheet with name, private / public, the room code (made for you, not editable),
// and the playlists to play (pick one or more). Opens from the Library; Create → the room page.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { useT } from '../i18n';
import { useNav } from '../nav/Nav';
import { popMode, POP_ACCENTS } from '../theme/pop';
import { useProfile } from '../data/profile';
import { getLikedTracks, getPlaylists } from '../data/db';
import { createRoom, reserveRoomCode, RoomPlaylist, RoomPrivacy } from '../data/rooms';
import { useActionSheet } from './ActionSheet';
import { canCopy, copyText, FloatPopup, PopButton, PopCard, PopInput, PopupHeader } from './PopKit';
import { squareRadius } from './Glass';

// Liked Songs first, then the playlists made on this phone
function myPlaylists(): RoomPlaylist[] {
  const out: RoomPlaylist[] = [];
  try {
    const liked = getLikedTracks();
    out.push({ source: 'local', id: 'liked', title: 'Liked Songs', thumb: liked[0]?.thumb, count: liked.length });
    for (const p of getPlaylists()) out.push({ source: 'local', id: p.id, title: p.title, thumb: p.thumb, count: p.count });
  } catch {
    // no database (web): nothing to offer
  }
  return out.filter((p) => p.count > 0);
}

export function CreateRoomPopup({ onClose }: { onClose: () => void }) {
  const { theme } = useTheme();
  const t = useT();
  const { push } = useNav();
  const sheet = useActionSheet();
  const profile = useProfile();
  const reduced = useReducedMotion();
  const { text, textSecondary } = theme.colors;
  const pop = popMode.on;
  const list = useMemo(myPlaylists, []);
  const [name, setName] = useState(() => t('room.defaultName', { name: profile.name }));
  const [privacy, setPrivacy] = useState<RoomPrivacy>('public');
  const [code, setCode] = useState('');
  const [picked, setPicked] = useState<string[]>(() => (list[0] ? [list[0].id] : []));
  const [busy, setBusy] = useState(false);
  const [codeFailed, setCodeFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    // no code (network hiccup): the room still gets one when it is created
    reserveRoomCode()
      .then((c) => alive && setCode(c))
      .catch(() => alive && setCodeFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const toggle = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const create = async (close: () => void) => {
    if (busy || (!code && !codeFailed) || !picked.length) return;
    setBusy(true);
    try {
      const room = await createRoom({ code, name, privacy, playlists: list.filter((p) => picked.includes(p.id)) });
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      push({ type: 'room', id: room.id });
      close();
    } catch {
      sheet.toast(t('room.createFail'));
      setBusy(false);
    }
  };

  const label = (s: string, right?: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 18, marginBottom: 8 }}>
      <Text style={{ color: textSecondary, fontSize: 12.5, fontWeight: '800' }}>{s}</Text>
      {!!right && <Text style={{ color: text, fontSize: 12.5, fontWeight: '800' }}>{right}</Text>}
    </View>
  );

  return (
    <FloatPopup onClose={onClose} align="bottom" keyboard maxWidth={560}>
      {(close) => (
        <PopCard radius={26} solid={0.6} style={{ maxHeight: '100%' }} innerStyle={{ maxHeight: '100%' }}>
          <PopupHeader title={t('room.createTitle')} onClose={close} />
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, paddingBottom: 16 }}>
            {label(t('room.name'))}
            <PopInput value={name} onChangeText={setName} maxLength={40} returnKeyType="done" />

            {label(t('room.privacy'))}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PopButton
                height={46}
                style={{ flex: 1 }}
                fill={privacy === 'private' ? POP_ACCENTS.yellow : undefined}
                icon={<Ionicons name="lock-closed" size={17} color={privacy === 'private' && pop ? '#111111' : text} />}
                label={t('room.private')}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setPrivacy('private');
                }}
              />
              <PopButton
                height={46}
                style={{ flex: 1 }}
                fill={privacy === 'public' ? POP_ACCENTS.yellow : undefined}
                icon={<Ionicons name="earth" size={17} color={privacy === 'public' && pop ? '#111111' : text} />}
                label={t('room.public')}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setPrivacy('public');
                }}
              />
            </View>
            <Animated.Text key={privacy} entering={FadeIn.duration(reduced ? 80 : 160)} style={{ color: textSecondary, fontSize: 12.5, lineHeight: 17, marginTop: 8 }}>
              {t(privacy === 'public' ? 'room.hint.public' : 'room.hint.private')}
            </Animated.Text>

            {label(t('room.code'))}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  flex: 1,
                  height: 46,
                  borderRadius: squareRadius(46),
                  borderWidth: 2,
                  borderStyle: 'dashed',
                  borderColor: pop ? popMode.ink : theme.colors.border,
                  backgroundColor: pop ? `${popMode.ink}0D` : 'rgba(127,127,127,0.12)',
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 14,
                  gap: 10,
                }}
              >
                {codeFailed && !code ? (
                  <Text style={{ color: textSecondary, fontSize: 22, fontWeight: '900', letterSpacing: 5 }}>----</Text>
                ) : code ? (
                  <Animated.Text entering={FadeIn.duration(reduced ? 80 : 220)} style={{ color: text, fontSize: 22, fontWeight: '900', letterSpacing: 5 }}>
                    {code}
                  </Animated.Text>
                ) : (
                  <ActivityIndicator color={textSecondary} />
                )}
                <Text numberOfLines={1} style={{ flex: 1, color: textSecondary, fontSize: 11.5, fontWeight: '700' }}>
                  {t('room.codeHint')}
                </Text>
              </View>
              {canCopy() && (
              <PopButton
                square
                height={46}
                disabled={!code}
                accessibilityLabel={t('room.copy')}
                icon={<Ionicons name="copy-outline" size={20} color={text} />}
                onPress={async () => {
                  if (await copyText(code)) sheet.toast(t('room.copied'));
                }}
              />
              )}
            </View>

            {label(t('room.pickPlaylists'), t('room.selected', { n: picked.length }))}
            {list.length === 0 ? (
              <Text style={{ color: textSecondary, fontSize: 13.5, paddingVertical: 8 }}>{t('room.noPlaylists')}</Text>
            ) : (
              list.map((p, i) => {
                const on = picked.includes(p.id);
                return (
                  <Animated.View key={p.id} entering={i < 12 ? FadeInDown.delay(reduced ? 0 : i * 30).duration(reduced ? 80 : 220) : undefined} style={{ marginBottom: 9 }}>
                    <PopCard radius={16} onPress={() => toggle(p.id)} fill={on ? POP_ACCENTS.yellow : undefined} innerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 }}>
                      <View style={{ width: 42, height: 42, borderRadius: 10, overflow: 'hidden', backgroundColor: 'rgba(127,127,127,0.3)', borderWidth: pop ? 2 : 0, borderColor: popMode.ink, alignItems: 'center', justifyContent: 'center' }}>
                        {p.thumb ? <Image source={{ uri: p.thumb }} style={{ width: '100%', height: '100%' }} /> : <Ionicons name={p.id === 'liked' ? 'heart' : 'musical-notes'} size={20} color={textSecondary} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={{ color: on && pop ? '#111111' : text, fontSize: 14.5, fontWeight: '800' }}>
                          {p.title}
                        </Text>
                        <Text style={{ color: on && pop ? '#33333399' : textSecondary, fontSize: 12, fontWeight: '600', marginTop: 1 }}>{t('room.songs', { n: p.count })}</Text>
                      </View>
                      <View
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: squareRadius(26),
                          borderWidth: 2,
                          borderColor: pop ? popMode.ink : theme.colors.border,
                          backgroundColor: on ? (pop ? popMode.ink : theme.colors.accent) : 'transparent',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {on && (
                          <Animated.View entering={ZoomIn.duration(reduced ? 60 : 160)}>
                            <Ionicons name="checkmark" size={17} color={pop ? '#FFFFFF' : theme.colors.onAccent} />
                          </Animated.View>
                        )}
                      </View>
                    </PopCard>
                  </Animated.View>
                );
              })
            )}

            <PopButton
              height={54}
              fill={POP_ACCENTS.lime}
              label={t('room.createGo')}
              disabled={(!code && !codeFailed) || !picked.length || busy}
              onPress={() => create(close)}
              style={{ marginTop: 14 }}
              icon={busy ? <ActivityIndicator color={pop ? '#111111' : text} /> : undefined}
            />
          </ScrollView>
        </PopCard>
      )}
    </FloatPopup>
  );
}

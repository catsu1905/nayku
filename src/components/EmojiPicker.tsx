// Emoji reactions like the phone keyboard (04/12).
//   ReactionRow   the row on the room page: 4 recent reactions + "+". Tap = send. Long-press a tile or tap "+" = open the picker.
//   EmojiPicker   floating card above the pressed tile: search, all emoji of the Unicode set in groups, group tabs.
// The emoji data (unicode-emoji-json, ~400 KB) is required only when the picker opens, so Home never loads it.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { popMode, POP_ACCENTS } from '../theme/pop';
import { useT } from '../i18n';
import { cacheGet, cacheSet } from '../data/db';
import { sendReaction } from '../data/rooms';
import { EASE, PopButton, PopCard, PopInput } from './PopKit';

type Emoji = { emoji: string; name: string };
type Group = { slug: string; emojis: Emoji[] };

const DEFAULT_RECENTS = ['🔥', '❤️', '😂', '👏'];
const RECENT_KEY = 'rooms:recentReactions';
const MAX_RECENTS = 4;
// tab glyphs: Recent + the 9 Unicode groups, in the order of the data file
const TAB_GLYPHS = ['🕘', '😀', '🧑', '🐶', '🍔', '✈️', '⚽', '💡', '🔣', '🏳️'];

let groupsCache: Group[] | null = null;
function loadGroups(): Group[] {
  if (!groupsCache) groupsCache = require('unicode-emoji-json/data-by-group.json') as Group[];
  return groupsCache;
}

// ---------------------------------------------------------------------------------------------------------------
export function useRecentReactions(): [string[], (e: string) => void] {
  const [recents, setRecents] = useState<string[]>(() => {
    const v = cacheGet<string[]>(RECENT_KEY)?.value;
    return Array.isArray(v) && v.length ? v.slice(0, MAX_RECENTS) : DEFAULT_RECENTS;
  });
  const push = (e: string) => {
    setRecents((cur) => {
      const next = [e, ...cur.filter((x) => x !== e)].slice(0, MAX_RECENTS);
      cacheSet(RECENT_KEY, next);
      return next;
    });
  };
  return [recents, push];
}

type Anchor = { x: number; y: number; w: number; h: number };

// ---------------------------------------------------------------------------------------------------------------
export function EmojiPicker({ anchor, recents, onPick, onClose }: { anchor: Anchor; recents: string[]; onPick: (e: string) => void; onClose: () => void }) {
  const { theme } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const pop = popMode.on;
  const { text, textSecondary } = theme.colors;
  const [tab, setTab] = useState(1); // 0 = recent, 1..9 = groups
  const [query, setQuery] = useState('');
  const [kb, setKb] = useState(0);
  const groups = useMemo(loadGroups, []);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // geometry: the card sits above the pressed tile, clamped inside the screen (and above the keyboard)
  const W = Math.min(376, width - 24);
  const cols = 8;
  const cell = Math.min(44, Math.floor((W - 16) / cols));
  const H = Math.min(330, height - kb - insets.top - insets.bottom - 24);
  const left = Math.max(12, Math.min(anchor.x + anchor.w / 2 - W / 2, width - W - 12));
  const maxTop = height - kb - H - Math.max(12, kb ? 8 : insets.bottom);
  const top = Math.max(insets.top + 8, Math.min(anchor.y - H - 10, maxTop));
  const originX = Math.max(0, Math.min(W, anchor.x + anchor.w / 2 - left));

  // open: the card pops from the pressed tile (spring); close: 150 ms fade + 0.95 scale
  const open = useSharedValue(0);
  const closing = useSharedValue(0);
  useEffect(() => {
    open.set(reduced ? withTiming(1, { duration: 120, easing: EASE }) : withSpring(1, { duration: 300, dampingRatio: 0.7 }));
  }, [open, reduced]);
  const done = useRef(false);
  const close = () => {
    if (done.current) return;
    done.current = true;
    Keyboard.dismiss();
    closing.set(withTiming(1, { duration: 150, easing: EASE }));
    setTimeout(onClose, 150);
  };
  const cardStyle = useAnimatedStyle(() => {
    const o = open.get();
    const c = closing.get();
    return {
      opacity: Math.min(1, o * 1.6) * (1 - c),
      transform: reduced ? [] : [{ scale: (0.6 + 0.4 * o) * (1 - 0.05 * c) }],
    };
  });

  const q = query.trim().toLowerCase();
  const data: Emoji[] = useMemo(() => {
    if (q) return groups.flatMap((g) => g.emojis).filter((e) => e.name.toLowerCase().includes(q));
    if (tab === 0) return recents.map((e) => ({ emoji: e, name: e }));
    return groups[tab - 1]?.emojis ?? [];
  }, [q, tab, groups, recents]);

  const choose = (e: string) => {
    Haptics.selectionAsync().catch(() => {});
    onPick(e);
    close();
  };

  const dark = theme.colors.statusBar === 'light-content';
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close} supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}>
      <View style={{ flex: 1 }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,8,24,0.18)' }]} onPress={close} accessibilityLabel="close" />
        <Animated.View style={[{ position: 'absolute', left, top, width: W, height: H, transformOrigin: `${originX}px ${H}px` }, cardStyle]}>
          <PopCard radius={24} solid={0.7} style={{ flex: 1 }} innerStyle={{ flex: 1 }}>
            {/* glass theme: the card sits on a blur ("liquid"); Pop is the flat outlined card */}
            {!pop && Platform.OS === 'ios' && (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 24, overflow: 'hidden' }]}>
                <BlurView intensity={45} tint={dark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
              </View>
            )}
            <View style={{ padding: 8, paddingBottom: 4 }}>
              <View>
                <PopInput value={query} onChangeText={setQuery} height={40} placeholder={t('room.emojiSearch')} placeholderTextColor={textSecondary} autoCorrect={false} style={{ paddingLeft: 38 }} />
                <View pointerEvents="none" style={{ position: 'absolute', left: 13, top: 0, bottom: 0, justifyContent: 'center' }}>
                  <Ionicons name="search" size={18} color={textSecondary} />
                </View>
              </View>
            </View>
            <FlatList
              key={`${cols}:${cell}`}
              data={data}
              numColumns={cols}
              keyExtractor={(e) => e.emoji}
              getItemLayout={(_, i) => ({ length: cell, offset: cell * Math.floor(i / cols), index: i })}
              initialNumToRender={64}
              maxToRenderPerBatch={48}
              windowSize={5}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 4 }}
              ListEmptyComponent={<Text style={{ color: textSecondary, textAlign: 'center', marginTop: 24, fontSize: 13.5 }}>{t('room.emojiNone')}</Text>}
              renderItem={({ item }) => (
                <Pressable onPress={() => choose(item.emoji)} accessibilityLabel={item.name} style={({ pressed }) => ({ width: cell, height: cell, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: pressed ? 'rgba(127,127,127,0.25)' : 'transparent' })}>
                  <Text style={{ fontSize: Math.round(cell * 0.6) }}>{item.emoji}</Text>
                </Pressable>
              )}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 4, paddingBottom: 8 }}>
              {TAB_GLYPHS.map((g, i) => (
                <PopButton
                  key={g}
                  square
                  height={Math.min(30, Math.floor((W - 16 - 9 * 3) / 10))}
                  fill={!q && tab === i ? (pop ? POP_ACCENTS.yellow : theme.colors.accent) : undefined}
                  accessibilityLabel={g}
                  onPress={() => {
                    setQuery('');
                    setTab(i);
                    Haptics.selectionAsync().catch(() => {});
                  }}
                >
                  <Text style={{ fontSize: 14 }}>{g}</Text>
                </PopButton>
              ))}
            </View>
          </PopCard>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The reaction row: 4 recent reactions + "+" (5 equal cells). Tap sends, long-press or "+" opens the picker.
export function ReactionRow({ roomId, disabled, height = 52 }: { roomId: string; disabled?: boolean; height?: number }) {
  const { theme } = useTheme();
  const t = useT();
  const [recents, pushRecent] = useRecentReactions();
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const refs = useRef<Record<string, React.ElementRef<typeof View> | null>>({});

  const send = (e: string) => {
    sendReaction(roomId, e);
    pushRecent(e);
  };
  const openFrom = (key: string) => {
    if (disabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    refs.current[key]?.measureInWindow((x, y, w, h) => setAnchor({ x, y, w, h }));
  };

  return (
    <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {recents.map((e) => (
          <View key={e} ref={(r) => { refs.current[e] = r; }} collapsable={false} style={{ flex: 1, minWidth: 0 }}>
            <PopButton
              height={height}
              style={{ width: '100%', paddingHorizontal: 0 }}
              disabled={disabled}
              accessibilityLabel={e}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                send(e);
              }}
              onLongPress={() => openFrom(e)}
            >
              <Text style={{ fontSize: 24 }}>{e}</Text>
            </PopButton>
          </View>
        ))}
        <View ref={(r) => { refs.current['+'] = r; }} collapsable={false} style={{ flex: 1, minWidth: 0 }}>
          <PopButton
            height={height}
            style={{ width: '100%', paddingHorizontal: 0 }}
            fill={POP_ACCENTS.lilac}
            disabled={disabled}
            accessibilityLabel={t('room.moreEmoji')}
            onPress={() => openFrom('+')}
            icon={<Ionicons name="add" size={26} color={popMode.on ? '#111111' : theme.colors.text} />}
          />
        </View>
      </View>
      {anchor && <EmojiPicker anchor={anchor} recents={recents} onPick={send} onClose={() => setAnchor(null)} />}
    </>
  );
}

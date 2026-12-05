// Home's Live / Song / Feed switch as a small dock (Tyson 06/12).
//  - The chosen tab shows icon + label on a light pill (like the main dock's selected tab, no colour); the others are icons.
//  - Drag across it to switch, like the dock.
//  - It is ONE floating bar: it sits under the greeting and, once scrolled up to the top of the screen, stays there.
//    Scrolling down shrinks it to a pill with only the chosen tab; scrolling up (or tapping the pill) opens it again.
//    Being a single bar, there is never a second copy of it on screen (the old sticky pill + header tiles could overlap).
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeProvider';
import { popMode } from '../theme/pop';
import { useT } from '../i18n';
import { GlassFill, glassShadow } from './Glass';
import { Tap } from './Tap';
import { FeedIcon, ForYouIcon, RoomIcon } from './ZyxIcons';
import type { HomeTabId } from './HomeBento';

const ORDER: HomeTabId[] = ['rooms', 'forYou', 'community'];
const KEY = { rooms: 'home.tab.rooms', forYou: 'home.tab.forYou', community: 'home.tab.community' } as const;
const H = 52;
const PAD = 5;
const ICON_W = 52;
const EASE = { duration: 240, easing: Easing.bezier(0.23, 1, 0.32, 1) };

function Icon({ id, color }: { id: HomeTabId; color: string }) {
  if (id === 'community') return <FeedIcon size={22} color={color} />;
  if (id === 'rooms') return <RoomIcon size={22} color={color} />;
  return <ForYouIcon size={22} color={color} />;
}

export function HomeSwitcher({
  value,
  onChange,
  y,
  anchor,
  stickTop = 0,
  floating = true,
}: {
  value: HomeTabId;
  onChange: (v: HomeTabId) => void;
  y?: SharedValue<number>; // list scroll offset (floating only)
  anchor?: SharedValue<number>; // where the bar sits inside the scrolled content (its top, in content coordinates)
  stickTop?: number; // screen y where it stays once scrolled up to it
  floating?: boolean;
}) {
  const { theme } = useTheme();
  const t = useT();
  const pop = popMode.on;
  const ink = pop ? popMode.ink : theme.colors.text;
  const [labelW, setLabelW] = useState<Record<HomeTabId, number>>({ rooms: 40, forYou: 44, community: 40 });
  const selW = (id: HomeTabId) => 14 + 22 + 8 + labelW[id] + 16;
  const sel = ORDER.indexOf(value);

  // segment widths, animated when the choice changes (chosen = icon + label, others = icon)
  const w0 = useSharedValue(sel === 0 ? selW('rooms') : ICON_W);
  const w1 = useSharedValue(sel === 1 ? selW('forYou') : ICON_W);
  const w2 = useSharedValue(sel === 2 ? selW('community') : ICON_W);
  const si = useSharedValue(sel);
  useEffect(() => {
    w0.value = withTiming(sel === 0 ? selW('rooms') : ICON_W, EASE);
    w1.value = withTiming(sel === 1 ? selW('forYou') : ICON_W, EASE);
    w2.value = withTiming(sel === 2 ? selW('community') : ICON_W, EASE);
    si.value = sel;
  }, [sel, labelW]); // eslint-disable-line react-hooks/exhaustive-deps

  // 0 = open bar, 1 = small pill (only while stuck at the top and scrolling down)
  const c = useSharedValue(0);
  useAnimatedReaction(
    () => (floating && y && anchor ? [y.value, anchor.value] : [0, 0]),
    (now, prev) => {
      if (!floating || !prev) return;
      const stuck = now[1] > 0 && now[1] - now[0] < stickTop;
      const dy = now[0] - prev[0];
      if (!stuck) {
        if (c.value !== 0) c.value = withTiming(0, EASE);
      } else if (dy > 6 && c.value === 0) c.value = withTiming(1, EASE);
      else if (dy < -6 && c.value === 1) c.value = withTiming(0, EASE);
    }
  );

  const before = useDerivedValue(() => (si.value === 0 ? 0 : si.value === 1 ? w0.value : w0.value + w1.value));
  const selWidth = useDerivedValue(() => (si.value === 0 ? w0.value : si.value === 1 ? w1.value : w2.value));
  const barStyle = useAnimatedStyle(() => {
    const full = w0.value + w1.value + w2.value + PAD * 2;
    const small = selWidth.value + PAD * 2;
    const top = floating && y && anchor ? Math.max(stickTop, anchor.value - y.value) : 0;
    return { width: full + (small - full) * c.value, transform: [{ translateY: top }] };
  });
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -before.value * c.value }] }));
  const hiStyle = useAnimatedStyle(() => ({ left: PAD + before.value * (1 - c.value), width: selWidth.value }));
  const segStyle = (i: number, w: SharedValue<number>) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedStyle(() => ({ width: w.value, opacity: si.value === i ? 1 : 1 - c.value }));
  const s0 = segStyle(0, w0);
  const s1 = segStyle(1, w1);
  const s2 = segStyle(2, w2);
  const segStyles = [s0, s1, s2];

  // drag across the bar to switch (like the dock)
  const pick = (i: number) => {
    const id = ORDER[i];
    if (id && id !== value) {
      Haptics.selectionAsync().catch(() => {});
      onChange(id);
    }
  };
  const expand = () => {
    c.value = withTiming(0, EASE);
  };
  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      if (c.value > 0.5) return;
      const x = e.x - PAD;
      const i = x < w0.value ? 0 : x < w0.value + w1.value ? 1 : 2;
      if (i !== si.value) {
        si.value = i;
        scheduleOnRN(pick, i);
      }
    },
  });

  const hi = pop ? 'rgba(0,0,0,0.08)' : theme.colors.glassTint === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.07)';
  const shell = pop
    ? { backgroundColor: theme.colors.surface, borderWidth: Math.min(popMode.line, 2.5), borderColor: popMode.ink, boxShadow: popMode.offset ? `${popMode.offset}px ${popMode.offset}px 0px ${popMode.shadow}` : undefined }
    : glassShadow(0.6, theme.colors.glassTint !== 'dark');

  const bar = (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.bar, shell, barStyle]}>
        {!pop && (
          <View style={[StyleSheet.absoluteFill, { borderRadius: H / 2, overflow: 'hidden' }]}>
            <GlassFill radius={H / 2} solid={0.5} slab dock />
          </View>
        )}
        <View style={[StyleSheet.absoluteFill, { borderRadius: H / 2, overflow: 'hidden' }]} pointerEvents="box-none">
          <Animated.View pointerEvents="none" style={[styles.hi, { backgroundColor: hi }, hiStyle]} />
          <Animated.View style={[styles.row, rowStyle]}>
            {ORDER.map((id, i) => {
              const on = i === sel;
              return (
                <Animated.View key={id} style={[styles.seg, segStyles[i]]}>
                  <Tap
                    kind="row"
                    radius={(H - PAD * 2) / 2}
                    accessibilityLabel={t(KEY[id])}
                    accessibilityState={{ selected: on }}
                    onPress={() => (c.value > 0.5 ? expand() : pick(i))}
                    style={styles.tap}
                  >
                    <Icon id={id} color={ink} />
                    {on && (
                      <Text numberOfLines={1} style={[styles.label, { color: ink }]}>
                        {t(KEY[id])}
                      </Text>
                    )}
                  </Tap>
                </Animated.View>
              );
            })}
          </Animated.View>
        </View>
      </Animated.View>
    </GestureDetector>
  );

  return (
    <>
      {/* label widths, measured once off screen so the chosen segment fits its label exactly */}
      <View pointerEvents="none" style={styles.measure}>
        {ORDER.map((id) => (
          <Text
            key={id}
            style={styles.label}
            onLayout={(e) => {
              const w = Math.ceil(e.nativeEvent.layout.width);
              setLabelW((m) => (m[id] === w ? m : { ...m, [id]: w }));
            }}
          >
            {t(KEY[id])}
          </Text>
        ))}
      </View>
      {floating ? (
        <View pointerEvents="box-none" style={styles.float}>
          {bar}
        </View>
      ) : (
        <View style={{ alignItems: 'flex-start' }}>{bar}</View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  float: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'center' },
  bar: { height: H, borderRadius: H / 2, borderCurve: 'continuous' },
  hi: { position: 'absolute', top: PAD, height: H - PAD * 2, borderRadius: (H - PAD * 2) / 2 },
  row: { position: 'absolute', left: PAD, top: PAD, bottom: PAD, flexDirection: 'row' },
  seg: { height: H - PAD * 2, overflow: 'hidden' },
  tap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  label: { fontSize: 15, fontWeight: '800' },
  measure: { position: 'absolute', opacity: 0, left: -1000, top: 0, flexDirection: 'row', gap: 20 },
});

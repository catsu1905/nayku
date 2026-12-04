// The react button of the room page (04/12): shows the current reaction (default heart).
//   tap         sends it (tiny pop of the icon)
//   long-press  opens a small menu above the button with our 8 icons; the picked one is sent and becomes the button's icon
// The choice is remembered on this phone ('rooms:reaction'). On the wire a reaction is its emoji (see ReactIcons).
import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { POP_ACCENTS } from '../theme/pop';
import { cacheGet, cacheSet } from '../data/db';
import { sendReaction } from '../data/rooms';
import { EASE, PopButton, PopCard } from './PopKit';
import { DEFAULT_REACTION, REACTIONS, ReactionIcon, reactionEmoji, type ReactionId } from './ReactIcons';

const STORE_KEY = 'rooms:reaction';
const CELL = 52; // one menu cell (the button inside is 48)
const COLS = 4;
const PAD = 8;

type Anchor = { x: number; y: number; w: number; h: number };

// One cell of the menu: comes in after the one before it (fade + 6 pt rise)
function MenuCell({ id, index, current, onPick }: { id: ReactionId; index: number; current: boolean; onPick: (id: ReactionId) => void }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(reduced ? withTiming(1, { duration: 120, easing: EASE }) : withDelay(index * 25, withTiming(1, { duration: 180, easing: EASE })));
  }, [index, reduced, p]);
  const style = useAnimatedStyle(() => ({ opacity: p.get(), transform: reduced ? [] : [{ translateY: (1 - p.get()) * 6 }] }));
  return (
    <Animated.View style={[{ width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center' }, style]}>
      <PopButton square height={48} fill={current ? POP_ACCENTS.yellow : undefined} accessibilityLabel={id} onPress={() => onPick(id)} icon={<ReactionIcon id={id} size={28} />} />
    </Animated.View>
  );
}

function ReactMenu({ anchor, current, onPick, onClose }: { anchor: Anchor; current: ReactionId; onPick: (id: ReactionId) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();

  // geometry: above the button, 10 pt gap, clamped inside the screen with 12 pt margins
  const W = COLS * CELL + PAD * 2;
  const H = 2 * CELL + PAD * 2;
  const left = Math.max(12, Math.min(anchor.x + anchor.w / 2 - W / 2, width - W - 12));
  const top = Math.max(insets.top + 8, anchor.y - H - 10);
  const originX = Math.max(0, Math.min(W, anchor.x + anchor.w / 2 - left));

  // open: spring from the button; close: 150 ms fade + 0.95 scale. Reduced motion: fade only
  const open = useSharedValue(0);
  const closing = useSharedValue(0);
  useEffect(() => {
    open.set(reduced ? withTiming(1, { duration: 120, easing: EASE }) : withSpring(1, { duration: 300, dampingRatio: 0.7 }));
  }, [open, reduced]);
  const done = useRef(false);
  const close = (after?: () => void) => {
    if (done.current) return;
    done.current = true;
    closing.set(withTiming(1, { duration: 150, easing: EASE }));
    setTimeout(() => {
      onClose();
      after?.();
    }, 150);
  };
  const cardStyle = useAnimatedStyle(() => {
    const o = open.get();
    const c = closing.get();
    return {
      opacity: Math.min(1, o * 1.6) * (1 - c),
      transform: reduced ? [] : [{ scale: (0.6 + 0.4 * o) * (1 - 0.05 * c) }],
    };
  });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => close()} supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}>
      <View style={{ flex: 1 }}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="close" />
        <Animated.View style={[{ position: 'absolute', left, top, width: W, height: H, transformOrigin: `${originX}px ${H}px` }, cardStyle]}>
          <PopCard radius={22} solid={0.7} innerStyle={{ padding: PAD, flexDirection: 'row', flexWrap: 'wrap' }}>
            {REACTIONS.map((r, i) => (
              <MenuCell
                key={r.id}
                id={r.id}
                index={i}
                current={r.id === current}
                onPick={(id) => {
                  Haptics.selectionAsync().catch(() => {});
                  close(() => onPick(id));
                }}
              />
            ))}
          </PopCard>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function ReactButton({ roomId, size, disabled }: { roomId: string; size: number; disabled?: boolean }) {
  const reduced = useReducedMotion();
  const [current, setCurrent] = useState<ReactionId>(() => {
    const v = cacheGet<ReactionId>(STORE_KEY)?.value;
    return REACTIONS.some((r) => r.id === v) ? (v as ReactionId) : DEFAULT_REACTION;
  });
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const box = useRef<React.ElementRef<typeof View>>(null);

  // tiny pop of the icon when a reaction is sent: 1 → 1.2 → 1 in 220 ms
  const pulse = useSharedValue(1);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));
  const popIcon = () => {
    if (reduced) return;
    pulse.set(withSequence(withTiming(1.2, { duration: 110, easing: EASE }), withTiming(1, { duration: 110, easing: EASE })));
  };

  const tap = () => {
    Haptics.selectionAsync().catch(() => {});
    sendReaction(roomId, reactionEmoji(current));
    popIcon();
  };
  const longPress = () => {
    if (disabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    box.current?.measureInWindow((x, y, w, h) => setAnchor({ x, y, w, h }));
  };
  const pick = (id: ReactionId) => {
    cacheSet(STORE_KEY, id);
    setCurrent(id);
    sendReaction(roomId, reactionEmoji(id));
    popIcon();
  };

  return (
    <>
      <View ref={box} collapsable={false}>
        <PopButton
          square
          height={size}
          disabled={disabled}
          accessibilityLabel={current}
          onPress={tap}
          onLongPress={longPress}
          icon={
            <Animated.View style={iconStyle}>
              <ReactionIcon id={current} size={Math.round(size * 0.54)} />
            </Animated.View>
          }
        />
      </View>
      {anchor && <ReactMenu anchor={anchor} current={current} onPick={pick} onClose={() => setAnchor(null)} />}
    </>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tap } from './Tap';
import Svg, { Line, Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, SharedValue, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { popMode, POP_ACCENTS } from '../theme/pop';
import { useTheme } from '../theme/ThemeProvider';

// A post drawn as a ticket: a body and a stub (the small panel on the right), cut by a dashed tear line with a
// half-round notch at each end. The outline is vector so the notches are real holes (they show whatever is behind the
// card). Once the post has been opened ("torn") the stub comes away along a jagged edge.

export const STUB_W = 64;
const R = 18; // corner radius
const NR = 11; // notch radius
const PAD = 6; // room in the SVG for the jagged edge and the hard shadow
const ZSTEP = 9; // height of one tooth of the torn edge

type Look = { fill: string; stroke: string; lw: number; shadow: string; o: number };

// Jagged tear edge, shared by body and stub so the two halves fit back together. Offsets are in px around the edge
const zig = (k: number, n: number) => (k === 0 || k === n ? 0 : (((k * 37) % 7) - 3) * 0.8);
function zigPoints(x: number, y0: number, y1: number, down: boolean) {
  const n = Math.max(2, Math.floor((y1 - y0) / ZSTEP));
  let d = '';
  for (let k = 0; k <= n; k++) {
    const kk = down ? k : n - k;
    d += ` L${x + zig(kk, n)},${y0 + ((y1 - y0) * kk) / n}`;
  }
  return d;
}

// Path of the body (edge on its right) or of the stub (edge on its left). stroke is open on the tear edge until torn
function piece(side: 'body' | 'stub', w: number, h: number, lw: number, torn: boolean) {
  const i = lw / 2;
  const t = i;
  const b = h - i;
  let d: string;
  if (side === 'body') {
    d = `M${w},${b - NR} A${NR},${NR} 0 0 0 ${w - NR},${b} H${i + R} A${R},${R} 0 0 1 ${i},${b - R} V${t + R} A${R},${R} 0 0 1 ${i + R},${t} H${w - NR} A${NR},${NR} 0 0 0 ${w},${t + NR}`;
    if (torn) d += zigPoints(w, t + NR, b - NR, true);
  } else {
    d = `M0,${t + NR} A${NR},${NR} 0 0 0 ${NR},${t} H${w - R} A${R},${R} 0 0 1 ${w},${t + R} V${b - R} A${R},${R} 0 0 1 ${w - R},${b} H${NR} A${NR},${NR} 0 0 0 0,${b - NR}`;
    if (torn) d += zigPoints(0, t + NR, b - NR, false);
  }
  return { stroke: torn ? d + ' Z' : d, fill: d + ' Z' };
}

function PieceSvg({ side, w, h, look, torn }: { side: 'body' | 'stub'; w: number; h: number; look: Look; torn: boolean }) {
  const p = piece(side, w, h, look.lw, torn);
  const W = w + 2 * PAD + look.o;
  return (
    <Svg width={W} height={h + look.o} viewBox={`${-PAD} 0 ${W} ${h + look.o}`} style={{ position: 'absolute', left: -PAD, top: 0 }} pointerEvents="none">
      {look.o > 0 && <Path d={p.fill} fill={look.shadow} transform={`translate(${look.o} ${look.o})`} />}
      <Path d={p.fill} fill={look.fill} />
      <Path d={p.stroke} fill="none" stroke={look.stroke} strokeWidth={look.lw} strokeLinejoin="round" strokeLinecap="round" />
      {side === 'stub' && !torn && (
        <Line x1={look.lw / 2} y1={look.lw / 2 + NR + 4} x2={look.lw / 2} y2={h - look.lw / 2 - NR - 4} stroke={look.stroke} strokeWidth={look.lw} strokeDasharray={[6, 5]} />
      )}
    </Svg>
  );
}

export function useTicketLook(stubColor: string): { body: Look; stub: Look } {
  const { theme } = useTheme();
  if (popMode.on) {
    const o = popMode.offset;
    const base = { stroke: popMode.ink, lw: popMode.line, shadow: popMode.shadow, o };
    return { body: { ...base, fill: popMode.fill }, stub: { ...base, fill: stubColor } };
  }
  const base = { stroke: 'rgba(255,255,255,0.22)', lw: 1, shadow: 'transparent', o: 0 };
  const rgb = theme.colors.glassRgb;
  return { body: { ...base, fill: `rgba(${rgb},0.55)` }, stub: { ...base, fill: stubColor } };
}

export function TicketShell({ torn, onBodyPress, stubColor, stub, children }: { torn: boolean; onBodyPress: () => void; stubColor: string; stub: React.ReactNode; children: React.ReactNode }) {
  const look = useTicketLook(stubColor);
  const reduced = useReducedMotion();
  const [bs, setBs] = useState({ w: 0, h: 0 });
  const [ss, setSs] = useState({ w: 0, h: 0 });
  // 0 = joined, 1 = torn open. A small pull the other way first, then it springs open
  const phase = useSharedValue(torn ? 1 : 0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!torn) {
      phase.set(0);
      return;
    }
    if (reduced) phase.set(1);
    else phase.set(withSequence(withTiming(-0.25, { duration: 90, easing: Easing.bezier(0.23, 1, 0.32, 1) }), withSpring(1, { duration: 420, dampingRatio: 0.6 })));
  }, [torn, reduced, phase]);

  const bodyStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -phase.get() * 2 }, { rotate: `${-phase.get()}deg` }], transformOrigin: 'right bottom' }));
  const stubStyle = useAnimatedStyle(() => ({ transform: [{ translateX: phase.get() * 6 }, { translateY: phase.get() * 4 }, { rotate: `${phase.get() * 3.5}deg` }], transformOrigin: 'left bottom' }));
  const onB = (e: LayoutChangeEvent) => setBs({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });
  const onS = (e: LayoutChangeEvent) => setSs({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });

  return (
    <View style={{ flexDirection: 'row', marginBottom: 14 + look.body.o, marginRight: look.body.o }}>
      <Animated.View style={[{ flex: 1 }, bodyStyle]} onLayout={onB}>
        {bs.w > 0 && <PieceSvg side="body" w={bs.w} h={bs.h} look={look.body} torn={torn} />}
        {/* the ticket's paper shape is drawn by the SVG behind: a soft highlight on press, no movement (the tear animates it) */}
        <Tap kind="row" radius={10} onPress={onBodyPress} style={styles.body}>
          {children}
        </Tap>
      </Animated.View>
      <Animated.View style={[{ width: STUB_W, alignSelf: 'stretch' }, stubStyle]} onLayout={onS}>
        {ss.w > 0 && <PieceSvg side="stub" w={ss.w} h={ss.h} look={look.stub} torn={torn} />}
        <View style={styles.stub}>{stub}</View>
      </Animated.View>
    </View>
  );
}

// ───────── Square action boxes (rounded corners, ink outline, hard shadow that collapses on press) ─────────

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const BOX = 40;
const BOX_R = 12;
const PARTICLE_COLORS = [POP_ACCENTS.pink, POP_ACCENTS.lime, POP_ACCENTS.yellow, POP_ACCENTS.lilac, POP_ACCENTS.sky, POP_ACCENTS.coral, POP_ACCENTS.mint, POP_ACCENTS.pink];

function Particle({ p, i, n, soft }: { p: SharedValue<number>; i: number; n: number; soft: boolean }) {
  const a = (i / n) * Math.PI * 2 + 0.3;
  const r = soft ? 26 : 34;
  const style = useAnimatedStyle(() => {
    const v = p.get();
    return { opacity: v <= 0 ? 0 : v < 0.7 ? 1 : Math.max(0, (1 - v) / 0.3), transform: [{ translateX: Math.cos(a) * r * v }, { translateY: Math.sin(a) * r * v }, { scale: 0.4 + 0.7 * v }] };
  });
  const size = soft ? 7 : 9;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', left: BOX / 2 - size / 2, top: BOX / 2 - size / 2, width: size, height: size, backgroundColor: soft ? '#fff' : PARTICLE_COLORS[i % PARTICLE_COLORS.length], borderRadius: i % 2 ? 2 : size / 2 },
        !soft && { borderWidth: 1.5, borderColor: popMode.ink },
        style,
      ]}
    />
  );
}

// Confetti around the heart. Plays when `k` changes (k > 0)
function Burst({ k, soft }: { k: number; soft: boolean }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (k <= 0) return;
    p.set(0);
    p.set(withTiming(1, { duration: 560, easing: Easing.bezier(0.23, 1, 0.32, 1) }));
  }, [k, p]);
  const n = soft ? 5 : 8;
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <Particle key={i} p={p} i={i} n={n} soft={soft} />
      ))}
    </>
  );
}

// The face of a box moves by the shadow offset on press, so it lands exactly on its hard shadow
export function SquareBox({ size = BOX, fill, onPress, disabled, children, burstKey = 0, label }: { size?: number; fill: string; onPress?: () => void; disabled?: boolean; children: React.ReactNode; burstKey?: number; label?: string }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const o = pop ? Math.max(3, Math.round(popMode.offset * 0.75)) : 0;
  const down = useSharedValue(0);
  const face = useAnimatedStyle(() => (pop ? { transform: [{ translateX: down.get() * o }, { translateY: down.get() * o }] } : { transform: [{ scale: 1 - down.get() * 0.07 }] }));
  const edge = pop ? { borderWidth: Math.min(popMode.line, 2.5), borderColor: popMode.ink } : { borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      onPressIn={() => down.set(withTiming(1, { duration: 90, easing: Easing.bezier(0.23, 1, 0.32, 1) }))}
      onPressOut={() => down.set(reduced ? withTiming(0, { duration: 90 }) : withSpring(0, { duration: 300, dampingRatio: 0.6 }))}
      style={{ width: size, height: size, opacity: disabled ? 0.4 : 1 }}
    >
      {pop && !!o && <View style={{ position: 'absolute', left: o, top: o, width: size, height: size, borderRadius: BOX_R, borderCurve: 'circular', backgroundColor: popMode.shadow }} />}
      <Animated.View style={[{ width: size, height: size, borderRadius: BOX_R, borderCurve: 'circular', backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }, edge, face]}>{children}</Animated.View>
      {!reduced && burstKey > 0 && <Burst k={burstKey} soft={!pop} />}
    </Pressable>
  );
}

// One action: a box with an icon and the count next to it. `motion` picks the icon animation
export function ActionBox({ icon, active, activeFill, activeColor, count, onPress, disabled, motion, label }: { icon: IconName; active?: boolean; activeFill: string; activeColor?: string; count?: number; onPress: () => void; disabled?: boolean; motion: 'heart' | 'bubble' | 'spin'; label?: string }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const pop = popMode.on;
  const s = useSharedValue(1);
  const rot = useSharedValue(0);
  const [burst, setBurst] = useState(0);
  const prev = useRef(!!active);
  const pulse = (soft: boolean) => {
    if (reduced) return;
    s.set(soft ? withSequence(withTiming(1.22, { duration: 120 }), withSpring(1, { duration: 260, dampingRatio: 0.7 })) : withSequence(withTiming(0.6, { duration: 90 }), withSpring(1.35, { duration: 200, dampingRatio: 0.5 }), withSpring(1, { duration: 220, dampingRatio: 0.7 })));
  };
  // Optimistic updates change `active` right away, so animate on the change, not on the press
  useEffect(() => {
    if (prev.current === !!active) return;
    prev.current = !!active;
    if (motion === 'heart') {
      if (active) {
        pulse(!pop);
        setBurst((v) => v + 1);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    } else if (motion === 'spin') {
      if (!reduced) rot.set(withTiming(active ? 180 : 0, { duration: 400, easing: Easing.bezier(0.23, 1, 0.32, 1) }));
      else rot.set(active ? 180 : 0);
      if (active) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }, { rotate: `${rot.get()}deg` }] }));
  const ink = pop ? popMode.ink : theme.colors.text;
  const fill = active ? activeFill : pop ? popMode.fill : 'rgba(255,255,255,0.18)';
  const iconColor = active && activeColor ? activeColor : ink;
  return (
    <View style={styles.action}>
      <SquareBox
        fill={fill}
        disabled={disabled}
        label={label}
        burstKey={motion === 'heart' ? burst : 0}
        onPress={() => {
          if (motion === 'bubble' && !reduced) s.set(withSequence(withTiming(0.8, { duration: 90 }), withSpring(1.2, { duration: 200, dampingRatio: 0.5 }), withSpring(1, { duration: 200, dampingRatio: 0.7 })));
          onPress();
        }}
      >
        <Animated.View style={iconStyle}>
          <Ionicons name={icon} size={22} color={iconColor} />
        </Animated.View>
      </SquareBox>
      {!!count && <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: '800', marginLeft: popMode.on ? 6 : 4 }}>{count}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingLeft: 14, paddingRight: 12, paddingVertical: 12 },
  stub: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  action: { flexDirection: 'row', alignItems: 'center' },
});

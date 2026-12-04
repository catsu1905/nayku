import React, { createContext, useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import RNMaskedView from '@react-native-masked-view/masked-view';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

const MaskedView = RNMaskedView as unknown as React.ComponentType<any>;
import { useTheme } from '../theme/ThemeProvider';
import { POP_DARK, popMode } from '../theme/pop';
import { Ionicons } from '@expo/vector-icons';
import { SmartImage } from './Cover';
import type { Track } from '../data/mock';

// Lớp kính mờ (frosted) phủ kín khung chứa nó, đặt làm con đầu tiên của dock, mini player, popup...
// Gồm: làm mờ phần phía sau (độ mờ chỉnh trong Theme Studio) + lớp màu theo theme + viền mảnh.
// Độ mờ = 0 thì thành nền đặc theo theme.
// Android: expo-blur mặc định chỉ phủ màu trong suốt (làm mờ thật trên Android rất tốn máy), nhìn vẫn như kính nhạt.
// solid: độ đậm tối thiểu của lớp màu (0..1). Dock dùng mức cao để luôn rõ ràng như thanh tab của Apple Music
// slab: kiểu "tấm kính" của Apple Music: lớp màu mỏng hơn để thấy rõ phần mờ phía sau, thêm vệt sáng ở mép trên
// và viền sáng mảnh như cạnh kính bắt sáng, nên trông như một tấm kính thật đặt nổi trên nền
// Mức kính dùng chung cả app (thanh "Độ mờ kính" trong Theme Studio, 0..100):
//  0   = gần như trong suốt: nhìn rõ nền phía sau (trời sao, ảnh...), chỉ phủ một lớp màu rất mỏng
//  100 = kính mờ đục: làm nhoè mạnh, lớp màu dày
// (Trước đây kéo về 0 lại thành nền đặc, ngược với cảm giác "trong suốt")
// level: 0..1. intensity: độ nhoè cho BlurView. alpha(min, max): độ đậm lớp phủ theo mức kính
export function useGlass() {
  const { theme } = useTheme();
  const level = Math.max(0, Math.min(1, theme.glass.blur / 100));
  return {
    level,
    intensity: Math.round(level * 60),
    alpha: (min: number, max: number) => min + (max - min) * level,
  };
}

// Liquid Glass thật của iOS (iOS 26 trở lên, cần bản app có module expo-glass-effect).
// Không có (Android, iOS cũ, bản app cũ chưa build lại) thì dùng kính tự vẽ bên dưới.
type LGModule = typeof import('expo-glass-effect');
const LG: LGModule | null = (() => {
  if (Platform.OS !== 'ios') return null;
  try {
    const m = require('expo-glass-effect') as LGModule;
    return m.isLiquidGlassAvailable() && m.isGlassEffectAPIAvailable() ? m : null;
  } catch {
    return null;
  }
})();
export const hasLiquidGlass = !!LG;

// ---------------- Liquid Glass chỉ dùng ở dock + mini player ----------------
// 4 lần sửa (2544d2d, 32c715e, 319da56, 43636ed) không giữ được Liquid Glass trong các vùng hay bị ẩn / làm mờ (tab, trang mở chồng,
// player): log cho thấy JS đã bật kính đúng lúc nhưng iOS không vẽ. Apple (diễn đàn dev): kính từng ở trong view cha mờ thì không
// vẽ lại, lỗi này không xảy ra với kính làm mờ kiểu cũ (UIBlurEffect). Dock và mini player luôn hiện nên chưa lần nào mất kính.
// → Mọi tấm kính nằm trong GlassInside dùng kính tự vẽ (BlurView + lớp màu + viền sáng); ngoài GlassInside vẫn là Liquid Glass thật
const GlassInsideCtx = createContext(false);
export function GlassInside({ children }: { children: React.ReactNode }) {
  return <GlassInsideCtx.Provider value>{children}</GlassInsideCtx.Provider>;
}

// Ba loại kính (Theme Studio): Trong / Mờ / Khói. Thanh "Độ mờ kính" chỉnh độ đậm bên trong loại đó
// Frosted (frost): the system's thick blur material, like the glass Tyson sees in the iOS app switcher — heavy blur,
// darkened + lightly tinted with the theme colour, a thin light rim, no reflection or refraction. Not Liquid Glass
// 27/11: the old self-drawn 'frost' was removed; 'frost' (Frosted) now uses the system thick-blur material that used to be
// called 'matte' (Tyson: that one is the real frosted look). Saved 'matte' themes are migrated to 'frost' in ThemeProvider.
// 27/11: 'smoke' was removed too; saved 'smoke' themes are migrated to 'frost' in ThemeProvider.
export type GlassMaterial = 'clear' | 'frost' | 'neon';

// Bóng hai lớp của tấm kính đặt nổi trên mặt bàn (công thức chốt từ trang thử kính):
// một bóng đậm, gọn sát chân + một bóng mềm, rộng. lift: độ nổi (1 = bình thường, cầm lên thì lớn hơn)
export function glassShadow(lift = 1, light = false) {
  // Pop: the hard shadow is drawn by GlassFill itself, on the same view as the outline — a shadow cast by the parent
  // left a thin light seam on curved edges however the colours were set (Library chips, 27/11). Here only the
  // corner shape is kept so the parent's own shape matches
  if (popMode.on) return { borderCurve: 'circular' } as const;
  return solidShadow(lift, light);
}

// Shadow for things that are NOT drawn by GlassFill (cover art, avatars, coloured buttons): in Pop a hard offset
// shadow on the view itself, otherwise the normal two-layer glass shadow
export function solidShadow(lift = 1, light = false) {
  if (popMode.on) {
    // Theme Studio → Pop → Shadow (none / short / long) and Shadow colour (ink / accent); smaller things get a shorter shadow
    if (!popMode.offset) return { boxShadow: undefined } as const;
    // Circular corners: iOS "continuous" corners go wrong when the radius is half the height or more (pills), and the
    // shadow and the outlined fill then don't line up — a double edge (Library "Artists" chip, 27/11)
    const o = Math.max(3, Math.round(popMode.offset * Math.min(lift, 1.5)));
    return { boxShadow: `${o}px ${o}px 0px ${popMode.shadow}`, borderCurve: 'circular' } as const;
  }
  const k = light ? 0.55 : 1;
  const e = 7 * lift;
  return {
    boxShadow: `0px ${(e * 0.25).toFixed(1)}px ${(e * 0.5).toFixed(1)}px rgba(0,0,0,${(0.45 * k).toFixed(2)}), 0px ${(e * 1.6).toFixed(1)}px ${(e * 4.2).toFixed(1)}px rgba(0,0,0,${(0.32 * k).toFixed(2)})`,
  } as const;
}

// Góc bo liền mạch kiểu icon iPhone (squircle) cho mọi tấm kính
export const SQUIRCLE = { borderCurve: 'continuous' as const };

// dark: luôn là kính tối (bảng mở từ trong player, chữ trắng) bất kể theme
// noRim: tắt ánh sáng ở viền (vệt sáng mép trên, bóng tối mép dưới, viền bắt sáng) — tuỳ chọn của dock.
// Liquid Glass thật của iOS tự vẽ ánh sáng viền và không tắt được, nên khi tắt thì dùng kính tự vẽ (vẫn mờ, vẫn trong)
// material / liquid: overrides used by the Glass Lab debug screen (compare each material, real Liquid Glass vs self-drawn)
// smaller things (chips, small buttons) get a slightly shorter shadow
export const popShadowOffset = (radius: number) => Math.max(3, Math.round(popMode.offset * (radius <= 20 ? 0.75 : 1)));

// Square buttons app-wide (Tyson 04/12): icon buttons are rounded squares, not circles. Corner radius for a button of this size
export const squareRadius = (size: number) => Math.round(size * 0.3);
// Press look for those buttons. Pop: the button drops by its shadow offset onto its hard shadow — pass the same `pressed`
// to its GlassFill so the shadow is hidden while pressed. Glass (or a button without a Pop shadow): a small shrink.
// Use with Pressable's style/children callbacks: style={({ pressed }) => [..., pressLook(pressed, radius)]}
export function pressLook(pressed: boolean, radius: number, popShadow = true) {
  if (!pressed) return null;
  if (popMode.on && popShadow && popMode.offset) {
    const o = popShadowOffset(radius);
    return { transform: [{ translateX: o }, { translateY: o }] };
  }
  return { transform: [{ scale: 0.93 }] };
}

// Pop fill whose hard shadow follows a Tap press: the parent slides by o·p, the shadow offset shrinks to o·(1−p),
// so on screen the shadow never moves and the face lands on it
function PopPressFill({ press, radius, fill, ink }: { press: SharedValue<number>; radius: number; fill: string; ink: string }) {
  const o = popShadowOffset(radius);
  const color = popMode.shadow;
  const sh = useAnimatedStyle(() => {
    const d = o * (1 - press.get());
    return { boxShadow: `${d}px ${d}px 0px ${color}` };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, borderCurve: 'circular', backgroundColor: fill, borderWidth: popMode.line, borderColor: ink }, sh]}
    />
  );
}

export function GlassFill({
  radius = 0,
  solid = 0,
  slab = false,
  dark: forceDark = false,
  noRim = false,
  material: forceMaterial,
  liquid,
  pressed = false,
  press,
}: {
  pressed?: boolean; // Pop: hide the hard shadow while the button is held down (see pressLook)
  press?: SharedValue<number>; // from <Tap shadow="fill">: the shadow shrinks as the face slides onto it (0 up … 1 down)
  radius?: number;
  solid?: number;
  slab?: boolean;
  dark?: boolean;
  noRim?: boolean;
  material?: GlassMaterial;
  liquid?: boolean;
}) {
  const { theme } = useTheme();
  const ctxInside = useContext(GlassInsideCtx);
  const inside = liquid === undefined ? ctxInside : !liquid;
  const glassRgb = forceDark ? '22,22,26' : theme.colors.glassRgb;
  const glassTint = forceDark ? 'dark' : theme.colors.glassTint;
  const border = forceDark ? 'rgba(255,255,255,0.14)' : theme.colors.border;
  const g = useGlass();
  const material: GlassMaterial = forceMaterial ?? theme.glass.material ?? 'clear';
  const dark = glassTint === 'dark';
  const real = Platform.OS !== 'web';
  // ---- Pop: a flat card with a thick ink outline (the hard shadow comes from glassShadow on the outer view).
  // Glass Lab passes an explicit material to compare glass types, so it keeps drawing glass
  if (theme.style === 'pop' && !forceMaterial) {
    const fill = forceDark ? POP_DARK.surface : theme.colors.surface;
    const ink = forceDark ? POP_DARK.border : theme.colors.border;
    if (press && solid !== 0 && popMode.offset) return <PopPressFill press={press} radius={radius} fill={fill} ink={ink} />;
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius, borderCurve: 'circular', backgroundColor: fill, borderWidth: popMode.line, borderColor: ink },
          // hard shadow on this same view (see glassShadow). solid 0 = a highlight inside another card: no shadow
          solid !== 0 && popMode.offset && !pressed ? { boxShadow: `${popShadowOffset(radius)}px ${popShadowOffset(radius)}px 0px ${popMode.shadow}` } : null,
        ]}
      />
    );
  }
  // ---- Neon: gần như trong suốt (nhoè rất nhẹ + lớp tối mỏng), chỉ có viền phát sáng màu đèn (chọn trong Theme Studio).
  // Quầng sáng toả RA NGOÀI nên lớp viền nằm ngoài khung cắt (không overflow: hidden), còn lớp nhoè nằm trong khung cắt
  if (material === 'neon') {
    const col = theme.glass.neon || theme.colors.accent;
    return (
      <>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, overflow: 'hidden' }]}>
          {real && <BlurView intensity={Math.round(10 + 30 * g.level)} tint="dark" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(8,8,20,${(0.22 + 0.4 * g.level + solid * 0.1 + (Platform.OS === 'android' ? 0.15 : 0)).toFixed(2)})` }]} />
        </View>
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            SQUIRCLE,
            { borderRadius: radius, borderWidth: 1.2, borderColor: col, boxShadow: `0px 0px 12px ${col}99, inset 0px 0px 9px ${col}40` },
          ]}
        />
      </>
    );
  }

  // ---- Frosted: the system's thick blur material
  if (material === 'frost') {
    const ios = Platform.OS === 'ios';
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, overflow: 'hidden' }]}>
        {/* Thanh "Độ mờ kính" chỉnh cả độ nhoè lẫn độ đặc: kéo về trái = vật liệu mỏng, nhoè nhẹ, trong (thấy nền phía sau);
            kéo về phải = vật liệu dày, đặc như màn đa nhiệm. (Bản đầu luôn dùng vật liệu dày nhất ở cường độ tối đa → đặc, không chỉnh được) */}
        {real && (
          <BlurView
            intensity={Math.round(ios ? 35 + 65 * g.level : 25 + 50 * g.level)}
            tint={
              ios
                ? g.level < 0.34
                  ? dark ? 'systemUltraThinMaterialDark' : 'systemUltraThinMaterialLight'
                  : g.level < 0.67
                  ? dark ? 'systemThinMaterialDark' : 'systemThinMaterialLight'
                  : dark ? 'systemMaterialDark' : 'systemMaterialLight'
                : dark ? 'dark' : 'light'
            }
            style={StyleSheet.absoluteFill}
          />
        )}
        {/* nhuộm nhẹ màu theme, đậm dần theo thanh "Độ mờ kính" */}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: real ? `rgba(${glassRgb},${(0.12 + 0.28 * g.level + solid * 0.08 + (ios ? 0 : 0.2)).toFixed(2)})` : theme.colors.surface }]} />
        {/* viền sáng mảnh, sáng hơn ở nửa trên */}
        <View style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, borderWidth: StyleSheet.hairlineWidth, borderColor: dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)' }]} />
        {!noRim && (
          <LinearGradient
            colors={[dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)']}
            locations={[0, 0.35]}
            style={StyleSheet.absoluteFill}
          />
        )}
      </View>
    );
  }

  // ---- iOS 26+: Liquid Glass thật (khúc xạ, mép kính, phản chiếu do hệ thống vẽ)
  if (LG && !noRim && !inside) {
    const tint =
      g.level > 0.02 || solid > 0
        ? `rgba(${glassRgb},${(0.22 * g.level + solid * 0.08).toFixed(2)})`
        : undefined;
    return (
      <LG.GlassView
        pointerEvents="none"
        glassEffectStyle="clear"
        tintColor={tint}
        colorScheme={dark ? 'dark' : 'light'}
        style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, overflow: 'hidden' }]}
      />
    );
  }

  // ---- Self-drawn glass (everything inside pages): each material has its own clear signature so the choice in
  // Theme Studio is visible across the whole app, modelled on the dock's real Liquid Glass:
  //  clear  — almost no blur or tint, strong edge light (lens rim) and a bright diagonal reflection
  const P = { blur: 3 + g.level * 14, tintA: 0.02 + 0.18 * g.level, sheen: 0.28, glow: `inset 0px 0px 14px rgba(255,255,255,${dark ? 0.16 : 0.28})` }; // clear
  const androidBoost = Platform.OS === 'android' ? 0.2 : 0;
  const a = Math.max(solid * (0.55 + 0.45 * g.level), P.tintA + androidBoost);
  const tint = `rgba(${glassRgb},${Math.min(0.92, a).toFixed(2)})`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, overflow: 'hidden' }]}>
      {real && <BlurView intensity={Math.round(P.blur)} tint={dark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: real ? tint : theme.colors.surface }]} />
      {/* diagonal reflection on the glass surface (strongest on clear) */}
      <LinearGradient
        colors={[`rgba(255,255,255,${P.sheen})`, `rgba(255,255,255,${(P.sheen / 4).toFixed(3)})`, 'rgba(255,255,255,0)', 'rgba(255,255,255,0)', `rgba(255,255,255,${(P.sheen / 3).toFixed(3)})`]}
        locations={[0, 0.22, 0.42, 0.72, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.75 }}
        style={StyleSheet.absoluteFill}
      />
      {/* lens edge: light caught inside the rim of the glass */}
      {!noRim && <View style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, boxShadow: P.glow }]} />}
      {/* mép dày: dải sáng mờ ở mép trên, dải tối ở mép dưới */}
      {!noRim && <LinearGradient
        colors={[dark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0)', dark ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.08)']}
        locations={[0, 0.18, 0.82, 1]}
        style={StyleSheet.absoluteFill}
      />}
      {/* cạnh kính: viền mảnh đều bốn phía + viền sáng hơn ở nửa trên (ánh đèn từ trên) */}
      <View style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, borderWidth: slab && !noRim ? 1 : StyleSheet.hairlineWidth, borderColor: noRim ? (dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)') : slab ? (dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.6)') : border }]} />
      {slab && !noRim && Platform.OS !== 'web' && (
        <MaskedView style={StyleSheet.absoluteFill} maskElement={<LinearGradient colors={['#000', 'transparent']} locations={[0, 0.55]} style={{ flex: 1 }} />}>
          <View style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.8)' }]} />
        </MaskedView>
      )}
    </View>
  );
}

// Ảnh bìa là chính tấm kính (mini player): mặt ảnh đặc, không trong suốt, còn phần "kính" nằm ở mép và góc —
// như ảnh được đúc trong một khối kính dày đặt trên mặt bàn:
//  1. vành khúc xạ: dải mép rộng ~8% cạnh hiện lại chính ảnh đó nhưng phóng to + nhoè (ánh sáng bẻ cong qua mép vát)
//  2. mép vát: sáng ở góc trên trái (đèn chiếu từ trên), tối dần về góc dưới phải
//  3. đường cạnh: viền sáng mảnh bắt sáng ở mép ngoài + một đường mảnh nơi mép vát gặp mặt phẳng
//  4. vệt phản chiếu chéo nhẹ trên mặt
// Bóng đổ do khung bên ngoài lo (glassShadow)
export function ArtSlab({ track, size, radius }: { track: Track; size: number; radius: number }) {
  const E = Math.max(4, Math.round(size * 0.085)); // bề rộng mép vát
  const masks = Platform.OS !== 'web';
  const round = [StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius }];
  const ring = (w: number) => <View style={[StyleSheet.absoluteFill, SQUIRCLE, { borderRadius: radius, borderWidth: w, borderColor: '#000' }]} />;
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: track.color }, SQUIRCLE]}>
      {track.thumb ? (
        <SmartImage url={track.thumb} size={180} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Ionicons name="musical-notes" size={Math.round(size * 0.36)} color="rgba(255,255,255,0.85)" />
        </View>
      )}
      {/* vệt phản chiếu chéo trên mặt */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']}
        locations={[0, 0.3, 0.55]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {masks && (
        <MaskedView pointerEvents="none" style={StyleSheet.absoluteFill} maskElement={ring(E)}>
          {/* 1. vành khúc xạ */}
          {track.thumb ? (
            <View style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.14 }] }]}>
              <SmartImage url={track.thumb} size={96} blurRadius={4} style={StyleSheet.absoluteFill} />
            </View>
          ) : null}
          {/* 2. mép vát: sáng trên trái → tối dưới phải */}
          <LinearGradient
            colors={['rgba(255,255,255,0.42)', 'rgba(255,255,255,0.1)', 'rgba(0,0,0,0.06)', 'rgba(0,0,0,0.34)']}
            locations={[0, 0.35, 0.65, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </MaskedView>
      )}
      {/* 3. đường cạnh: viền ngoài bắt sáng (sáng nhất ở góc trên trái, hắt lại nhẹ ở góc dưới phải) */}
      {masks ? (
        <MaskedView pointerEvents="none" style={StyleSheet.absoluteFill} maskElement={ring(1.25)}>
          <LinearGradient
            colors={['rgba(255,255,255,0.95)', 'rgba(255,255,255,0.25)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.5)']}
            locations={[0, 0.4, 0.7, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </MaskedView>
      ) : (
        <View pointerEvents="none" style={[...round, { borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' }]} />
      )}
      {/* đường mảnh nơi mép vát gặp mặt phẳng */}
      <View
        pointerEvents="none"
        style={[
          { position: 'absolute', left: E, top: E, right: E, bottom: E, borderRadius: Math.max(2, radius - E), borderWidth: StyleSheet.hairlineWidth },
          SQUIRCLE,
          { borderTopColor: 'rgba(0,0,0,0.25)', borderLeftColor: 'rgba(0,0,0,0.2)', borderRightColor: 'rgba(255,255,255,0.28)', borderBottomColor: 'rgba(255,255,255,0.32)' },
        ]}
      />
    </View>
  );
}

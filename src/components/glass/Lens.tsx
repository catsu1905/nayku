import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, FilterMode, MipmapMode, Picture, Skia, TileMode, type SkImage, type SkPicture } from '@shopify/react-native-skia';
import Animated, { measure, useAnimatedRef, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { lensPeak, type LensLook } from './materials';
import { useGlassScroll } from './scrollContext';

// The refracting part of the glass: the background image (backdrop.tsx), sampled at this glass's screen position and
// bent at the edge. Optics from quickliquid's PHYSICS.md, as on the test page: a rounded-rect glass slab whose edge rolls
// off in a circular bevel; light entering the bevel bends inward (Snell, n = 1.5), so the middle stays clear and the edge
// band shows the background pulled in from outside. Optional colour split (blue bends more) and a slight centre zoom.
const SKSL = `
uniform shader image;
uniform float2 size;
uniform float radius;
uniform float2 origin;
uniform float bezel;
uniform float strength;
uniform float chroma;
uniform float mag;
uniform float K;
uniform float peak;

float sdr(float2 p, float2 b, float r) {
  float2 q = abs(p) - b + float2(r);
  return length(max(q, float2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
// edge profile, normalised to 1 at its peak (the same curve as lensPeak in materials.ts, with T = 1.6 B)
float prof(float s) {
  float q = sqrt(s * (2.0 - s));
  float sig = 1.6 * (1.0 - s) / q;
  float ci = 1.0 / sqrt(1.0 + sig * sig);
  float si = sig * ci;
  float eta = 0.6666667;
  float st = eta * si;
  float ct = sqrt(max(0.0, 1.0 - st * st));
  float k = eta * ci - ct;
  return 1.6 * q * abs((k * si) / (-eta + k * ci)) / peak;
}
half4 main(float2 xy) {
  float2 c = size * 0.5;
  float2 p = xy - c;
  float d = sdr(p, c, radius);
  float e = 0.75;
  float2 g = float2(sdr(p + float2(e, 0.0), c, radius) - sdr(p - float2(e, 0.0), c, radius),
                    sdr(p + float2(0.0, e), c, radius) - sdr(p - float2(0.0, e), c, radius));
  float gl = length(g);
  float2 n = gl > 0.0001 ? g / gl : float2(0.0);
  float s = clamp(-d / bezel, 0.0001, 1.0);
  float v = s >= 1.0 ? 0.0 : prof(s);
  float2 off = -n * v * strength;
  if (mag > 1.0) { off += -(p / max(c.x, c.y)) * (1.0 - 1.0 / mag) * 0.6 * strength; }
  float2 at = origin + xy;
  if (chroma > 0.0) {
    half r = image.eval((at + off * (1.0 - 0.15 * chroma)) * K).r;
    half4 m = image.eval((at + off) * K);
    half b = image.eval((at + off * (1.0 + 0.21 * chroma)) * K).b;
    return half4(r, m.g, b, 1.0);
  }
  return image.eval((at + off) * K);
}`;

let effect: ReturnType<typeof Skia.RuntimeEffect.Make> | undefined;
const getEffect = () => {
  if (effect === undefined) {
    effect = Skia.RuntimeEffect.Make(SKSL);
    if (!effect) console.warn('[glass] lens shader failed to compile');
  }
  return effect;
};
const PEAK = lensPeak(1);
// false when the shader did not compile on this device: GlassFill then draws plain blur instead of an empty lens
export const lensAvailable = () => !!getEffect();

export function Lens({ image, scale, radius, look }: { image: SkImage; scale: number; radius: number; look: LensLook }) {
  const fx = getEffect();
  const ref = useAnimatedRef<Animated.View>();
  // where this glass is on screen, read every frame on the UI thread (it moves while its page scrolls)
  const box = useSharedValue([0, 0, 0, 0]);
  // A screen can hold dozens of glasses (and hidden tabs keep theirs mounted), so a glass that has not moved for a
  // while only checks every 4th frame; once it moves it checks every frame again.
  // Inside a list that shares its scroll offset (GlassScroll): measure only while the list is still (measure lags during
  // a scroll) and remember the position in list coordinates; while scrolling, move by the live offset
  const scroll = useGlassScroll();
  const idle = useSharedValue(0);
  const tick = useSharedValue(0);
  const still = useSharedValue(0); // frames the list offset has not changed
  const lastS = useSharedValue(0);
  const baseY = useSharedValue(Number.NaN); // glass top in list coordinates = pageY + offset at the last good measure
  useFrameCallback(() => {
    'worklet';
    const b = box.value;
    if (scroll) {
      const s = scroll.value;
      if (Math.abs(s - lastS.value) > 0.01) {
        lastS.value = s;
        still.value = 0;
        if (!Number.isNaN(baseY.value) && b[2] > 0) {
          box.value = [b[0], baseY.value - s, b[2], b[3]];
          idle.value = 0;
        }
        return;
      }
      if (still.value < 3) {
        still.value += 1;
        return; // let the layout settle before trusting measure again
      }
    }
    tick.value = (tick.value + 1) % 4;
    if (idle.value > 20 && tick.value !== 0) return;
    const m = measure(ref);
    if (!m) return;
    if (scroll) baseY.value = m.pageY + scroll.value;
    if (Math.abs(m.pageX - b[0]) > 0.25 || Math.abs(m.pageY - b[1]) > 0.25 || m.width !== b[2] || m.height !== b[3]) {
      box.value = [m.pageX, m.pageY, m.width, m.height];
      idle.value = 0;
    } else if (idle.value <= 20) idle.value += 1;
  });
  const child = useMemo(() => image.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Linear, MipmapMode.None), [image]);
  const { strength, bezel, chroma, mag } = look;
  const picture = useDerivedValue<SkPicture>(() => {
    const [x, y, w, h] = box.value;
    const rec = Skia.PictureRecorder();
    const cv = rec.beginRecording(Skia.XYWHRect(0, 0, Math.max(w, 1), Math.max(h, 1)));
    if (fx && w >= 1 && h >= 1) {
      const half = Math.min(w, h) / 2;
      const B = Math.max(1, bezel === 'dome' ? half : Math.min(bezel, half));
      const r = Math.min(radius, half);
      const paint = Skia.Paint();
      paint.setShader(fx.makeShaderWithChildren([w, h, r, x, y, B, strength, chroma, mag, scale, PEAK], [child]));
      cv.drawRect(Skia.XYWHRect(0, 0, w, h), paint);
    }
    return rec.finishRecordingAsPicture();
  });
  if (!fx) return null;
  return (
    <Animated.View ref={ref} pointerEvents="none" style={StyleSheet.absoluteFill} collapsable={false}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={picture} />
      </Canvas>
    </Animated.View>
  );
}

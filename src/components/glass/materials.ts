// Glass looks picked by Tyson from the 10-lens test page (05/12): 2, 3, 5, 6, 7, 8, 9 and 10.
// Each look = refraction (the theme background bent through the glass edge, see Lens.tsx) + frost + tint + an edge style.
// Numbers match the test page so the app looks like what he approved:
//  strength  most a background pixel moves at the glass edge (pt)
//  bezel     width of the bent edge band (pt); 'dome' = half the height (a full water-drop dome)
//  chroma    colour split at the edge (0 = none)
//  frost     blur of what is behind (pt, Gaussian sigma)
//  tint      colour wash on dark / light themes
//  rim       edge style: 'hair' thin line, 'none', 'glow' (ColorOS 17 contour glow), 'shade' (vivo frosted shading)
//  mag       slight zoom in the middle (1 = none)

export type LensMaterial = 'ios' | 'clean' | 'crystal' | 'droplet' | 'glow' | 'frosted' | 'smoky' | 'mist' | 'thin';
// 'liquid': real iOS Liquid Glass (the dock's glass) on everything, iOS 26+ only; elsewhere it is drawn as 'clean'
export type GlassMaterial = LensMaterial | 'liquid' | 'neon';
// 06/12 (Tyson): the Glass type list keeps only Liquid (iOS), Frosted and Neon; the other looks live on under 'Glass for cards'
export const GLASS_TYPES: GlassMaterial[] = ['liquid', 'frosted', 'neon'];
export const GLASS_MATERIALS: GlassMaterial[] = ['liquid', 'ios', 'clean', 'crystal', 'droplet', 'glow', 'frosted', 'smoky', 'mist', 'thin', 'neon'];

export type LensRim = 'hair' | 'none' | 'glow' | 'shade' | 'gloss';
export interface LensLook {
  strength: number;
  bezel: number | 'dome';
  chroma: number;
  frost: number;
  tintDark: string;
  tintLight: string;
  rim: LensRim;
  mag: number;
}

export const LENS: Record<LensMaterial, LensLook> = {
  // "Like iOS" (06/12): tuned to sit next to the dock's real iOS glass — clear middle, a strong bent edge, a faint lift and
  // a soft gloss on the top-left edge (much softer than iOS's white rim). For cards under iOS-glass controls
  ios: { strength: 20, bezel: 18, chroma: 0.25, frost: 0.5, tintDark: 'rgba(255,255,255,0.07)', tintLight: 'rgba(255,255,255,0.22)', rim: 'gloss', mag: 1.03 },
  clean: { strength: 16, bezel: 16, chroma: 0, frost: 1.5, tintDark: 'rgba(255,255,255,0.05)', tintLight: 'rgba(255,255,255,0.20)', rim: 'hair', mag: 1 },
  crystal: { strength: 22, bezel: 20, chroma: 0, frost: 0, tintDark: 'rgba(0,0,0,0)', tintLight: 'rgba(255,255,255,0.10)', rim: 'none', mag: 1 },
  droplet: { strength: 26, bezel: 'dome', chroma: 0.5, frost: 0, tintDark: 'rgba(255,255,255,0.04)', tintLight: 'rgba(255,255,255,0.14)', rim: 'none', mag: 1.08 },
  glow: { strength: 14, bezel: 16, chroma: 0, frost: 3, tintDark: 'rgba(255,255,255,0.05)', tintLight: 'rgba(255,255,255,0.22)', rim: 'glow', mag: 1 },
  frosted: { strength: 12, bezel: 14, chroma: 0, frost: 10, tintDark: 'rgba(40,28,24,0.28)', tintLight: 'rgba(255,255,255,0.34)', rim: 'shade', mag: 1 },
  smoky: { strength: 16, bezel: 16, chroma: 0, frost: 2, tintDark: 'rgba(8,8,12,0.32)', tintLight: 'rgba(20,20,26,0.10)', rim: 'hair', mag: 1 },
  mist: { strength: 14, bezel: 16, chroma: 0, frost: 4, tintDark: 'rgba(255,255,255,0.22)', tintLight: 'rgba(255,255,255,0.40)', rim: 'hair', mag: 1 },
  thin: { strength: 8, bezel: 8, chroma: 0, frost: 0.5, tintDark: 'rgba(255,255,255,0.04)', tintLight: 'rgba(255,255,255,0.16)', rim: 'hair', mag: 1 },
};

export const isLens = (m: GlassMaterial | undefined): m is LensMaterial => !!m && m !== 'neon' && m !== 'liquid';

// Saved themes from before 05/12: Glow (stored as 'clear') → glow, Frosted ('frost', and the even older 'matte'/'smoke') → frosted
export function migrateMaterial(m: unknown, fallback: GlassMaterial): GlassMaterial {
  if (m === 'clear') return 'glow';
  if (m === 'frost' || m === 'matte' || m === 'smoke') return 'frosted';
  return (GLASS_MATERIALS as unknown[]).includes(m) ? (m as GlassMaterial) : fallback;
}

// Edge treatments as inset shadows (the same values as the test page)
export function rimShadow(rim: LensRim, dark: boolean): string | undefined {
  switch (rim) {
    case 'hair':
      return dark ? 'inset 0px 0px 0px 0.75px rgba(255,255,255,0.14)' : 'inset 0px 0px 0px 0.75px rgba(0,0,0,0.08)';
    case 'glow':
      return dark
        ? 'inset 0px 0px 0px 1px rgba(255,255,255,0.07), inset 0px 0px 12px rgba(255,255,255,0.12), inset 0px -10px 16px -8px rgba(255,255,255,0.24), inset 0px 8px 14px -10px rgba(255,255,255,0.14)'
        : 'inset 0px 0px 0px 0.5px rgba(0,0,0,0.06), inset 0px 0px 12px rgba(255,255,255,0.35), inset 0px -10px 16px -8px rgba(255,255,255,0.6)';
    case 'gloss':
      return dark
        ? 'inset 1px 1px 0px rgba(255,255,255,0.30), inset -1px -1px 0px rgba(255,255,255,0.10), inset 0px 0px 0px 0.5px rgba(255,255,255,0.16), inset 0px 10px 18px -12px rgba(255,255,255,0.18)'
        : 'inset 1px 1px 0px rgba(255,255,255,0.75), inset -1px -1px 0px rgba(0,0,0,0.05), inset 0px 0px 0px 0.5px rgba(0,0,0,0.07)';
    case 'shade':
      return dark
        ? 'inset 0px 0px 22px rgba(0,0,0,0.25), inset 0px 12px 24px rgba(255,235,225,0.08), inset 0px 0px 0px 0.75px rgba(255,255,255,0.12)'
        : 'inset 0px 0px 22px rgba(0,0,0,0.08), inset 0px 12px 24px rgba(255,255,255,0.3), inset 0px 0px 0px 0.75px rgba(0,0,0,0.07)';
    default:
      return undefined;
  }
}

// Snell profile of the bent edge (quickliquid PHYSICS.md): z(s)=√(s(2−s))·T, slope σ=(T/B)(1−s)/√(s(2−s)), n = 1.5,
// Δ = z·|t_xy / t_z|. Returns the largest Δ so the shader can normalise (the shader computes the same curve per pixel)
export function lensPeak(B: number): number {
  const T = B * 1.6;
  const eta = 1 / 1.5;
  let mx = 0;
  for (let i = 1; i <= 256; i++) {
    const s = i / 256;
    const q = Math.sqrt(s * (2 - s));
    const sig = ((T / B) * (1 - s)) / q;
    const ci = 1 / Math.sqrt(1 + sig * sig);
    const si = sig * ci;
    const st = eta * si;
    const ct = Math.sqrt(Math.max(0, 1 - st * st));
    const k = eta * ci - ct;
    const d = T * q * Math.abs((k * si) / (-eta + k * ci));
    if (d > mx) mx = d;
  }
  return mx || 1;
}

import { createContext, useContext } from 'react';
import type { SkImage } from '@shopify/react-native-skia';

// Shared by backdrop.tsx (native only, draws the image) and Glass.tsx (everywhere, reads it). Type-only Skia import
export type Backdrop = { image: SkImage | null; scale: number; blurred: (sigma: number) => SkImage | null };
export const EMPTY_BACKDROP: Backdrop = { image: null, scale: 1, blurred: () => null };
export const BackdropContext = createContext<Backdrop>(EMPTY_BACKDROP);
export const useGlassBackdrop = () => useContext(BackdropContext);

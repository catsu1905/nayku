import { requireOptionalNativeModule } from 'expo';
import type { ImageSourcePropType } from 'react-native';
import type { StringKey } from '../i18n/strings';
import { log } from './applog';

// App icon collection (Settings → App icon), via expo-alternate-app-icons (30/11/2026).
// The icons themselves are built into the app (app.json → plugins → expo-alternate-app-icons): iOS and Android only
// switch between icons that were there at build time, so a new icon needs a new build, never just an OTA update.
// `id` is the icon name in app.json (null = the app's own default icon). Keep this list in the same order.
// Lavender and Mint are temporary test icons (recoloured default) until the real collection is designed.
export type AppIcon = { id: string | null; label: StringKey; preview: ImageSourcePropType };
export const APP_ICONS: AppIcon[] = [
  { id: null, label: 'appIcon.default', preview: require('../../assets/app-icons/previews/default.png') },
  { id: 'Lavender', label: 'appIcon.lavender', preview: require('../../assets/app-icons/previews/lavender.png') },
  { id: 'Mint', label: 'appIcon.mint', preview: require('../../assets/app-icons/previews/mint.png') },
];

type NativeIcons = {
  supportsAlternateIcons: boolean;
  getAppIconName(): string | null;
  setAlternateAppIcon(name: string | null): Promise<string | null>;
};
// Optional on purpose: phones on an older build get this code by OTA update without the native module, and must not
// crash. There the App icon row is simply hidden.
const native = requireOptionalNativeModule<NativeIcons>('ExpoAlternateAppIcons');

export function appIconsAvailable(): boolean {
  return !!native?.supportsAlternateIcons;
}

export function currentAppIcon(): string | null {
  try {
    const name = native?.getAppIconName() ?? null;
    return name === 'Default' ? null : name;
  } catch {
    return null;
  }
}

export async function setAppIcon(id: string | null): Promise<boolean> {
  if (!native) return false;
  try {
    await native.setAlternateAppIcon(id);
    log('ui', `đổi icon app: ${id ?? 'mặc định'}`);
    return true;
  } catch (e) {
    log('ui', `đổi icon app thất bại (${id ?? 'mặc định'}): ${String((e as Error)?.message ?? e)}`);
    return false;
  }
}

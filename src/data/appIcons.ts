import { requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';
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

function nativeIcon(): string | null {
  try {
    const name = native?.getAppIconName() ?? null;
    return name === 'Default' ? null : name;
  } catch {
    return null;
  }
}

// Android switches icons by turning launcher entries of the app on and off. Turning off the entry the screen was
// opened from closes the screen (log A51 30/11: app sent to the background, music paused, reopened on Home). So on
// Android the chosen icon waits here and is applied when the user leaves the app. iOS changes it right away.
let pending: string | null | undefined; // undefined = nothing waiting
let listening = false;
function applyOnLeave() {
  if (listening) return;
  listening = true;
  AppState.addEventListener('change', (s) => {
    if (s !== 'background' || pending === undefined || !native) return;
    const id = pending;
    pending = undefined;
    native
      .setAlternateAppIcon(id)
      .then(() => log('ui', `đổi icon app (khi rời app): ${id ?? 'mặc định'}`))
      .catch((e) => log('ui', `đổi icon app thất bại (${id ?? 'mặc định'}): ${String((e as Error)?.message ?? e)}`));
  });
}

// The icon the user chose: the waiting one on Android, else the one the home screen shows
export function currentAppIcon(): string | null {
  return pending !== undefined ? pending : nativeIcon();
}
export function appIconPending(): boolean {
  return pending !== undefined;
}

export async function setAppIcon(id: string | null): Promise<'done' | 'pending' | 'failed'> {
  if (!native) return 'failed';
  if (Platform.OS === 'android') {
    // picking the icon the home screen already shows cancels a waiting change
    pending = id === nativeIcon() ? undefined : id;
    applyOnLeave();
    log('ui', `chọn icon app: ${id ?? 'mặc định'} (đổi khi rời app)`);
    return pending === undefined ? 'done' : 'pending';
  }
  try {
    await native.setAlternateAppIcon(id);
    log('ui', `đổi icon app: ${id ?? 'mặc định'}`);
    return 'done';
  } catch (e) {
    log('ui', `đổi icon app thất bại (${id ?? 'mặc định'}): ${String((e as Error)?.message ?? e)}`);
    return 'failed';
  }
}

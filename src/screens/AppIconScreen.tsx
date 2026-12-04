import React from 'react';
import { Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useContentInsets } from '../components/FloatingDock';
import { useT } from '../i18n';
import { Group, GROUP_COLORS, PageHeader } from '../components/SettingsUI';
import { showToast } from '../components/toastBridge';
import { APP_ICONS, appIconPending, currentAppIcon, setAppIcon } from '../data/appIcons';
import type { AppIcon } from '../data/appIcons';
import { Tap } from '../components/Tap';

// Settings → App icon: pick the home screen icon from the collection built into the app (30/11/2026)
export function AppIconScreen() {
  const { theme } = useTheme();
  const t = useT();
  const pad = useContentInsets();
  const [current, setCurrent] = React.useState<string | null>(() => currentAppIcon());
  const [busy, setBusy] = React.useState(false);
  const [waiting, setWaiting] = React.useState(() => appIconPending());
  const pop = theme.style === 'pop';
  const nameOf = (icon: AppIcon) => (icon.labelKey ? t(icon.labelKey) : icon.label);

  const pick = async (id: string | null) => {
    if (busy || id === current) return;
    setBusy(true);
    const r = await setAppIcon(id);
    setBusy(false);
    if (r === 'failed') return showToast('appIcon.failed');
    setCurrent(id);
    setWaiting(r === 'pending');
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: pad.top + 8, paddingBottom: pad.bottom + pad.endPadding, paddingHorizontal: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}
      >
        <PageHeader title={t('settings.appIcon')} />
        <Group label={t('settings.appIcon')} color={GROUP_COLORS.yellow}>
          <View style={styles.grid}>
            {APP_ICONS.map((icon) => {
              const on = icon.id === current;
              return (
                <Tap
                  kind="row"
                  radius={12}
                  key={icon.id ?? 'default'}
                  onPress={() => pick(icon.id)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={nameOf(icon)}
                  style={[styles.tile]}
                >
                  <View
                    style={[
                      styles.frame,
                      { borderColor: on ? (pop ? '#111111' : theme.colors.accent) : 'transparent' },
                    ]}
                  >
                    <Image source={icon.preview} style={styles.icon} />
                    {on && (
                      <View style={[styles.check, { backgroundColor: theme.colors.accent }]}>
                        <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                      </View>
                    )}
                  </View>
                  <Text numberOfLines={1} style={[styles.label, { color: on ? theme.colors.text : theme.colors.textSecondary }]}>
                    {nameOf(icon)}
                  </Text>
                </Tap>
              );
            })}
          </View>
        </Group>
        {/* Android: the new icon is applied when the user leaves the app (see appIcons.ts) */}
        {waiting && (
          <View style={[styles.pending, { backgroundColor: theme.colors.accent }]}>
            <Ionicons name="time-outline" size={16} color={theme.colors.onAccent} />
            <Text style={{ flex: 1, color: theme.colors.onAccent, fontWeight: '700', fontSize: 13 }}>{t('appIcon.pending')}</Text>
          </View>
        )}
        <Text style={[styles.note, { color: theme.colors.textSecondary }]}>
          {t(Platform.OS === 'ios' ? 'appIcon.noteIos' : 'appIcon.noteAndroid')}
        </Text>
      </ScrollView>
    </View>
  );
}

const SIZE = 76;
const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingVertical: 14, paddingHorizontal: 6 },
  tile: { width: SIZE + 8, alignItems: 'center' },
  frame: { padding: 2, borderWidth: 2.5, borderRadius: 22, borderCurve: 'continuous' },
  icon: { width: SIZE - 6, height: SIZE - 6, borderRadius: 17, borderCurve: 'continuous' },
  check: { position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: 6, fontSize: 12.5, fontWeight: '700' },
  pending: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, borderCurve: 'continuous' },
  note: { marginTop: 12, marginHorizontal: 4, fontSize: 12.5, lineHeight: 17 },
});

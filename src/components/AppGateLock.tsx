import React, { useEffect } from 'react';
import { BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { useT } from '../i18n';
import { usePlayerPick } from '../player/PlayerProvider';
import { startAppGate, useAppGate } from '../data/appGate';
import { log } from '../data/applog';

// Full-screen lock shown when this build is below the minimum set in the app_gate table (see data/appGate.ts).
// It covers the whole app, swallows touches and the Android Back button, and pauses the music.
// Rendered only while locked; otherwise this component only runs the check.
export function AppGateLock() {
  const gate = useAppGate();
  const { theme } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { isPlaying, togglePlay } = usePlayerPick('isPlaying', 'togglePlay');

  useEffect(() => startAppGate(), []);

  // Music stops while locked, and stays stopped if something (headphones, lock screen) starts it again
  useEffect(() => {
    if (gate.locked && isPlaying) togglePlay();
  }, [gate.locked, isPlaying, togglePlay]);

  useEffect(() => {
    if (!gate.locked) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [gate.locked]);

  if (!gate.locked) return null;
  const c = theme.colors;
  const message = (theme.language === 'vi' ? gate.messageVi : gate.messageEn) ?? gate.messageEn ?? t('gate.message');
  const url = gate.url;
  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: c.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Ionicons name="lock-closed" size={44} color={c.accentText} />
      <Text style={[styles.title, { color: c.text }]}>{t('gate.title')}</Text>
      <Text style={[styles.body, { color: c.textSecondary }]}>{message}</Text>
      {!!url && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            log('ui', 'khoá app: bấm nút tải bản mới');
            void Linking.openURL(url).catch(() => {});
          }}
          style={({ pressed }) => [styles.button, { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={{ color: c.onAccent, fontWeight: '700', fontSize: 16 }}>{t('gate.button')}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 1000, elevation: 1000, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
  title: { fontSize: 22, fontWeight: '800', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 360 },
  button: { marginTop: 10, minHeight: 48, paddingHorizontal: 28, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
